"""Rebuild the small factory parts with the same SDK and flash modes as PlatformIO."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = HERE / "boot"
PACKAGES = Path(os.environ.get("PLATFORMIO_CORE_DIR", Path.home() / ".platformio")) / "packages"
SDK = PACKAGES / "framework-arduinoespressif32"
TOOLS = SDK / "tools"
TABLES = ["4MB_1MB_FS", "4MB_700k_FS", "8MB", "16MB_9MB_FS", "32MB"]
# The second-stage bootloader enables QIO/OPI. Its ROM header uses DIO/DOUT.
LOADERS = [
    ("esp32", "dio", 40, [4]), ("esp32", "qio", 80, [4]),
    ("esp32c3", "dio", 80, [4]), ("esp32c3", "qio", 80, [4]),
    ("esp32s2", "qio", 80, [4]), ("esp32s3", "qio", 80, [4, 8, 16]),
    ("esp32s3", "opi", 80, [16, 32])
]


def metadata(directory):
    """Read the selected PlatformIO tool's version."""
    return json.loads((directory / "package.json").read_text(encoding="utf-8"))["version"]


def sha(path):
    """Hash normalized CSV sources and exact binary images."""
    data = path.read_bytes()
    if path.suffix == ".csv":
        data = data.replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


if __name__ == "__main__":
    if not metadata(SDK).startswith("2.0.18"):
        raise SystemExit("Check the SDK before updating the boot profiles.")
    tool = next(p for p in PACKAGES.glob("tool-esptoolpy*") if metadata(p) == "4.7.4") / "esptool.py"
    OUT.mkdir(exist_ok=True)
    tables = {}
    for table in TABLES:
        csv = ROOT / "tools" / f"WLED_ESP32_{table}.csv"
        tables[table] = sha(csv)
        subprocess.run([sys.executable, TOOLS / "gen_esp32part.py", "-q", "--flash-size",
                        table.split("_")[0], csv, OUT / f"part-{table}.bin"], check=True)
    shutil.copyfile(TOOLS / "partitions/boot_app0.bin", OUT / "boot_app0.bin")
    for family, mode, mhz, sizes in LOADERS:
        elf = TOOLS / "sdk" / family / "bin" / f"bootloader_{mode}_{mhz}m.elf"
        for size in sizes:
            dest = OUT / f"{family}-{mode}-{size}.bin"
            subprocess.run([sys.executable, tool, "--chip", family, "elf2image",
                            "--flash_mode", "dout" if mode == "opi" else "dio", "--flash_freq", f"{mhz}m",
                            "--flash_size", f"{size}MB", "-o", dest, elf], check=True)
    manifest = {"sdk": metadata(SDK), "esptool": "4.7.4", "tables": tables,
                "files": {p.name: sha(p) for p in sorted(OUT.glob("*.bin"))}}
    (OUT / "profiles.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8", newline="\n")
