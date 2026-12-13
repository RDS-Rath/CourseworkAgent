"""Build the x86-64 Python 3.13 Lambda artifact from any development OS."""
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile, ZIP_DEFLATED, ZipInfo

backend = Path(__file__).resolve().parent
dist = backend.parent / "dist"
dist.mkdir(exist_ok=True)

with tempfile.TemporaryDirectory(dir=dist) as work:
    deps = Path(work) / "deps"
    subprocess.run([
        sys.executable, "-m", "pip", "install",
        "--platform", "manylinux2014_x86_64",
        "--platform", "manylinux_2_28_x86_64",
        "--implementation", "cp", "--python-version", "3.13",
        "--only-binary=:all:", "--no-compile", "--target", str(deps),
        "-r", str(backend / "requirements.txt"),
    ], check=True)
    archive = Path(work) / "api.zip"
    with ZipFile(archive, "w") as bundle:
        for source in (deps, backend / "src"):
            for path in sorted(source.rglob("*")):
                if not path.is_file() or "__pycache__" in path.parts:
                    continue
                entry = ZipInfo(path.relative_to(source).as_posix())
                entry.external_attr = 0o100644 << 16
                bundle.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
    archive.replace(dist / "api.zip")
print("Built dist/api.zip")
