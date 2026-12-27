"""Fetch only complete, published Chinese releases. No content from an archive is executed."""
from hashlib import sha256
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import zipfile

REPO = "xws4512/WLED-ZH-CN"
TAG = re.compile(r"v(\d+\.\d+\.\d+)-zh\.([1-9]\d*)")
HERE = Path(__file__).resolve().parent


def api(path, binary=False):
    """Get server-selected repository data, with bounded retries on transient failures."""
    args = ["gh", "api", f"repos/{REPO}/{path}"]
    if binary:
        args += ["-H", "Accept: application/octet-stream"]
    for attempt in range(3):
        try:
            out = subprocess.check_output(args, timeout=150)
            return out if binary else json.loads(out)
        except (subprocess.CalledProcessError, subprocess.TimeoutExpired):
            if attempt == 2:
                raise
            time.sleep(3 * (attempt + 1))


def candidates(releases):
    """Ignore drafts, prereleases and upstream tags, then take the newest three editions."""
    valid = [r for r in releases if not r["draft"] and not r["prerelease"]
             and TAG.fullmatch(r["tag_name"]) and r["published_at"]]
    return sorted(valid, key=lambda r: (r["published_at"], r["id"]), reverse=True)[:3]


def require(condition, reason):
    """Fail before publishing incomplete or ambiguous assets."""
    if not condition:
        raise ValueError(reason)


def unpack(release, directory):
    """Accept only named binaries matching the individual release assets and the checksum file."""
    tag = release["tag_name"]
    require(TAG.fullmatch(tag), "Invalid edition")
    assets = {f["name"]: f for f in release["assets"] if f["state"] == "uploaded"}
    prefix = "WLED_" + tag[1:] + "_"
    names = {f for f in assets if f.startswith(prefix) and f.endswith(".bin")}
    require(len(names) == 29 and all(re.fullmatch(r"WLED_[a-zA-Z0-9_.-]+\.bin", n) for n in names),
            "Expected all 29 named firmware assets")
    directory.mkdir(parents=True, exist_ok=True)
    archive = assets.get("WLED-" + tag[1:] + ".zip")
    if not archive:
        # A manually published release may contain only individual binaries and the checksum file.
        for name in sorted(names | {"SHA256SUMS.txt"}):
            asset = assets[name]
            require(0 < asset["size"] <= 8 * 1024 * 1024, "Invalid asset size")
            data = api("releases/assets/" + str(int(asset["id"])), True)
            require("sha256:" + sha256(data).hexdigest() == asset["digest"], "Asset mismatch " + name)
            (directory / name).write_bytes(data)
        return
    require(0 < archive["size"] <= 100 * 1024 * 1024, "Invalid ZIP size")
    payload = api("releases/assets/" + str(int(archive["id"])), True)
    require("sha256:" + sha256(payload).hexdigest() == archive["digest"], "ZIP hash mismatch")
    with zipfile.ZipFile(BytesIO(payload)) as bundle:
        require(len(set(bundle.namelist())) == len(bundle.namelist()), "Duplicate entries")
        for name in sorted(names | {"SHA256SUMS.txt"}):
            require(0 < bundle.getinfo(name).file_size <= 8 * 1024 * 1024, "Invalid member size")
            data = bundle.read(name)
            require("sha256:" + sha256(data).hexdigest() == assets[name]["digest"], "Asset mismatch " + name)
            (directory / name).write_bytes(data)


def main():
    """Stop on an invalid newest release so the last good Pages deployment stays live."""
    require(os.environ.get("GITHUB_REPOSITORY", REPO) == REPO, "Unexpected repository")
    releases = candidates(api("releases?per_page=100"))
    require(releases, "No published Chinese release")
    output = []
    for i, release in enumerate(releases):
        version = release["tag_name"][1:]
        directory = HERE / ".cache" / version
        try:
            unpack(release, directory)
            output.append(str(directory))
        except Exception as exc:
            if i == 0:
                raise
            print("Skipping unavailable historical edition", version, type(exc).__name__, file=sys.stderr)
    subprocess.run(["node", "build.mjs", *output], cwd=HERE, check=True)


if __name__ == "__main__":
    main()
