"""Exercise the release checklist on HEAD, without writing a ZIP or running Markdown."""
import io
import json
import os
import posixpath
import re
import shlex
import subprocess
import zipfile


def git(*args):
    return subprocess.check_output(["git", *args])


def doc(path):
    return git("show", f"HEAD:{path}").decode("utf-8")


def check_versions(version):
    tag = f"v{version}"
    ref = os.environ.get("GITHUB_REF", "")
    if ref.startswith("refs/tags/v") and ref != f"refs/tags/{tag}":
        raise ValueError(f"Tag {ref} does not match manifest {tag}")

    readme = doc("README.md")
    links = re.findall(r'/releases/download/[^)\s"]+', readme)
    expected = f"/releases/download/{tag}/course-downloader-{version}.zip"
    if not links or any(link != expected for link in links):
        raise ValueError(f"README download links must point to {expected}")

    if any(label != tag for label in re.findall(r"Download (v[\d.]+)", readme)):
        raise ValueError(f"README download label must match {tag}")

    for path in ("COMPATIBILITY.md", "PRIVACY.md", "CHANGELOG.md"):
        current = re.search(r"\bv?(\d+\.\d+\.\d+)\b", doc(path))
        if not current or current[1] != version:
            raise ValueError(f"Expected {tag} at the top of {path}")


def check_assets(files):
    def require(source, ref):
        path = posixpath.normpath(posixpath.join(posixpath.dirname(source), ref))
        if path not in files:
            raise ValueError(f"{source} references missing ZIP entry {path}")

    manifest = json.loads(files["manifest.json"])
    action = manifest["action"]
    for ref in (action["default_popup"], manifest["background"]["service_worker"],
                manifest["side_panel"]["default_path"], *manifest["icons"].values(),
                *action["default_icon"].values(), "background/archive.html"):
        require("manifest.json", ref)

    for script in manifest.get("content_scripts", []):
        for ref in script.get("js", []) + script.get("css", []):
            require("manifest.json", ref)

    for path, data in files.items():
        if path.endswith(".html"):
            for ref in re.findall(r"""<(?:link|script|img)\b[^>]*?\s(?:src|href)=["']([^"']+)""", data.decode()):
                require(path, ref)
        if path.endswith((".js", ".mjs")) and not path.startswith("viewer/pdfjs/"):
            text = data.decode()
            for args in re.findall(r"\bimportScripts\(([^)]*)\)", text):
                for ref in re.findall(r"""["']([^"']+)["']""", args):
                    require(path, ref)
            for ref in re.findall(r"""(?m)^\s*import\s+(?:[^;]*?\bfrom\s+)?["']([^"']+)["']""", text):
                require(path, ref)
    for ref in re.findall(r"""asset\(["']([^"']+)["']\)""", files["viewer/viewer.mjs"].decode()):
        if ref.endswith("/"):
            if not any(path.startswith("viewer/pdfjs/" + ref) for path in files):
                raise ValueError(f"Missing PDF.js directory {ref}")
        else:
            require("viewer/viewer.mjs", "pdfjs/" + ref)
    check_versions(manifest["version"])


runtime = ["manifest.json", "theme.css", "course.js", "sites.js", "background", "popup", "icons", "viewer"]
paths = [*runtime, ":(exclude)viewer/pdfjs/.gitattributes"]
example = next(line for line in doc(".github/RELEASING.md").splitlines() if line.startswith("git archive "))
if shlex.split(example.partition(" HEAD ")[2]) != paths:
    raise ValueError("Keep the release checklist and packaging test file lists in sync")

archive = git("archive", "--format=zip", "HEAD", *paths)
with zipfile.ZipFile(io.BytesIO(archive)) as package:
    entries = {item.filename: package.read(item) for item in package.infolist() if not item.is_dir()}
tracked = set(git("ls-tree", "-r", "--name-only", "HEAD", "--", *runtime).decode().splitlines())
tracked.discard("viewer/pdfjs/.gitattributes")
if set(entries) != tracked:
    raise ValueError(f"ZIP differs from tracked release files: {set(entries) ^ tracked}")
check_assets(entries)
print(f"Verified {len(entries)} packaged files and release versions.")
