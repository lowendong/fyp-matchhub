"""Copy approved uploads to a private bucket before enabling application writes."""

import argparse
from contextlib import closing
from mimetypes import guess_type
from pathlib import Path

from app.core.config import get_settings
from app.services.upload_storage import UPLOAD_AREAS, bucket_call


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=Path("uploads"))
    parser.add_argument("--apply", action="store_true", help="Write to the configured bucket after reviewing the count.")
    args = parser.parse_args()
    root = args.source.resolve()
    if not root.is_dir():
        parser.error("Choose a directory containing the approved upload files.")

    files = []
    for file in sorted(root.rglob("*")):
        if not file.is_file() or file.is_symlink() or not file.resolve().is_relative_to(root):
            continue
        relative = file.relative_to(root)
        if len(relative.parts) > 1 and relative.parts[0] in UPLOAD_AREAS:
            files.append((file, f"uploads/{relative.as_posix()}"))

    size = sum(file.stat().st_size for file, _ in files)
    print(f"{len(files)} files ({size:,} bytes) selected for the private bucket.")
    if not args.apply:
        return
    settings = get_settings()
    if not settings.upload_bucket:
        parser.error("Configure the private upload bucket before copying files.")

    copied = 0
    unchanged = 0
    for file, key in files:
        data = file.read_bytes()
        try:
            stored = bucket_call("get_object", key)
        except FileNotFoundError:
            bucket_call(
                "put_object", key, Body=data,
                ContentType=guess_type(file.name)[0] or "application/octet-stream",
            )
            copied += 1
        else:
            with closing(stored["Body"]) as existing:
                if existing.read() != data:
                    raise SystemExit("A bucket object differs from its local copy. Review the conflict before continuing.")
            unchanged += 1
    print(f"Copied {copied} files and verified {unchanged} already-matching files.")


if __name__ == "__main__":
    main()
