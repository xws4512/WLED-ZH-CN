"""Publish one approved firmware bundle. Never run code from the build artifact."""
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def require(condition, message):
    """Stop before publishing on any mismatch, including under python -O."""
    if not condition:
        raise ValueError(message)


def digest(content):
    """Compute the SHA-256 used by GitHub release assets."""
    return hashlib.sha256(content).hexdigest()


def gh(*args):
    """Use the ephemeral workflow token through GitHub CLI, with no shell."""
    return subprocess.check_output(["gh", *args], cwd=ROOT)


def edition():
    """Derive the release tag and exact artifact names from the reviewed manifest."""
    meta = json.loads((ROOT / "wled00/data/zh-cn.json").read_text(encoding="utf-8"))
    base = meta["upstream"]
    require(re.fullmatch(r"\d+\.\d+\.\d+", base), "Bad upstream version")
    require(type(meta["revision"]) is int and meta["revision"] > 0, "Bad revision")
    version = f"{base}-zh.{meta['revision']}"
    manifest = (ROOT / ".github/zh-cn-assets.txt").read_text(encoding="utf-8").splitlines()
    require(manifest and len(manifest) == len(set(manifest)), "Bad manifest")
    for name in manifest:
        require(re.fullmatch("WLED_" + re.escape(base) + r"_[A-Za-z0-9_-]+\.bin(?:\.gz)?", name), "Bad filename")
    return version, {name.replace(base, version, 1) for name in manifest}


def validate(archive, expected_hash, output):
    """Validate exact paths, sizes, digests, image headers and gzip pairs."""
    version, expected = edition()
    require(digest(archive.read_bytes()) == expected_hash, "Unapproved archive")
    wanted = expected | {"SHA256SUMS.txt"}
    with zipfile.ZipFile(archive) as bundle:
        require(len(bundle.infolist()) == len(wanted) and set(bundle.namelist()) == wanted, "Unexpected members")
        for item in bundle.infolist():
            require(0 < item.file_size <= 8 * 1024 * 1024, "Unexpected member size")
            (output / item.filename).write_bytes(bundle.read(item))
    entries = (output / "SHA256SUMS.txt").read_text(encoding="ascii").splitlines()
    require(len(entries) == len(expected), "Missing checksums")
    checksums = {name: sha for sha, name in (line.split("  ", 1) for line in entries)}
    require(set(checksums) == expected, "Unexpected checksum names")
    for name in sorted(expected):
        data = (output / name).read_bytes()
        require(digest(data) == checksums[name], "Checksum mismatch " + name)
        if name.endswith(".gz"):
            require(name[:-3] in expected, "Missing raw image")
            image = (output / name[:-3]).read_bytes()
            with gzip.open(output / name, "rb") as stream:
                require(stream.read(len(image) + 1) == image, "Inconsistent gzip data")
        else:
            require(data[0] == 0xE9, "Invalid image " + name)
    checksums["SHA256SUMS.txt"] = digest((output / "SHA256SUMS.txt").read_bytes())
    checksums[f"WLED-{version}.zip"] = expected_hash
    print("Verified", len(expected), "firmware files for", version, flush=True)
    return checksums


def publish(output):
    """Bind a draft to a successful, same-repository manual build, then verify all uploads."""
    repo = os.environ["GITHUB_REPOSITORY"]
    run = os.environ["VERIFIED_RUN"]
    expected_hash = os.environ["VERIFIED_SHA256"].lower()
    require(os.environ["GITHUB_REF"] == "refs/heads/zh-CN", "Wrong branch")
    require(re.fullmatch(r"[1-9][0-9]{0,19}", run), "Invalid run ID")
    require(re.fullmatch("[a-f0-9]{64}", expected_hash), "Invalid digest")
    version, _ = edition()
    tag = "v" + version
    api = "repos/" + repo
    url = f"{api}/actions/runs/{run}"
    info = json.loads(gh("api", url))
    require(info["conclusion"] == "success" and info["status"] == "completed", "Build not successful")
    require(info["head_repository"]["full_name"] == repo and info["head_branch"] == "zh-CN", "Wrong source")
    require(info["event"] == "workflow_dispatch" and info["path"] == ".github/workflows/zh-cn.yml", "Wrong workflow")
    commit = info["head_sha"]
    require(re.fullmatch("[a-f0-9]{40}", commit), "Invalid commit")
    comparison = json.loads(gh("api", f"{api}/compare/{commit}...{os.environ['GITHUB_SHA']}"))
    require(comparison["status"] in ("identical", "ahead"), "Unrelated build")
    require(comparison["total_commits"] < 250 and len(comparison["files"]) < 300, "Review range too large")
    allowed = (".github/releases/", ".github/workflows/publish.yml", "tools/publish-zh.py",
               "MAINTENANCE.zh-CN.md", "readme.md")
    for change in comparison["files"]:
        for key in ("filename", "previous_filename"):
            if key in change:
                name = change[key]
                require(name.startswith(allowed[0]) or name in allowed[1:], "Rebuild after project changes")
    notes = ROOT / ".github/releases" / (tag + ".md")
    require(notes.is_file(), "Release notes missing")
    require(not json.loads(gh("api", f"{api}/git/matching-refs/tags/{tag}")), "Existing tag; refusing to overwrite")
    artifacts = json.loads(gh("api", url + "/artifacts?per_page=100"))["artifacts"]
    matches = [a for a in artifacts if a["name"] == "WLED-" + version and not a["expired"]]
    require(len(matches) == 1, "Expected one matching bundle")
    artifact = matches[0]
    require(artifact["digest"] == "sha256:" + expected_hash, "GitHub digest mismatch")
    archive = output / f"WLED-{version}.zip"
    archive.write_bytes(gh("api", f"{api}/actions/artifacts/{int(artifact['id'])}/zip"))
    checksums = validate(archive, expected_hash, output)
    # Keep the release private until GitHub confirms the same digests for every asset.
    gh("release", "create", tag, "--repo", repo, "--target", commit, "--draft",
       "--title", f"WLED {version} 简体中文版", "--notes-file", str(notes),
       *(str(output / name) for name in sorted(checksums)))
    drafts = json.loads(gh("api", api + "/releases?per_page=100"))
    records = [r for r in drafts if r["draft"] and r["tag_name"] == tag and r["target_commitish"] == commit]
    require(len(records) == 1, "Review the draft before publication")
    release_id = int(records[0]["id"])
    for _ in range(8):
        assets = json.loads(gh("api", f"{api}/releases/{release_id}/assets?per_page=100"))
        actual = {a["name"]: a.get("digest") for a in assets if a["state"] == "uploaded"}
        if actual == {k: "sha256:" + v for k, v in checksums.items()} and len(assets) == len(checksums):
            break
        time.sleep(3)
    else:
        raise ValueError("Remote checksums differ. Draft left unpublished.")
    gh("release", "edit", tag, "--repo", repo, "--draft=false", "--latest")
    print(f"https://github.com/{repo}/releases/tag/{tag}")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        if len(sys.argv) == 4 and sys.argv[1] == "--check":
            validate(Path(sys.argv[2]), sys.argv[3].lower(), Path(tmp))
        elif len(sys.argv) == 1 and os.getenv("GITHUB_ACTIONS") == "true":
            publish(Path(tmp))
        else:
            raise SystemExit("Local usage: python tools/publish-zh.py --check <zip> <sha256>")
