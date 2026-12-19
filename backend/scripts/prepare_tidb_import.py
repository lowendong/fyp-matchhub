"""Create a separate TiDB import file from a MySQL Workbench export."""

import argparse
import re
from pathlib import Path


TABLE_LOCK = re.compile(rb"(?:LOCK TABLES `[^`\r\n]+` (?:READ(?: LOCAL)?|WRITE)|UNLOCK TABLES);", re.IGNORECASE)
DATABASE_SELECTION = re.compile(rb"(?:/\*!\d+\s+)?(?:CREATE\s+(?:DATABASE|SCHEMA)\b|USE\s+)", re.IGNORECASE)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, help="Original self-contained MySQL SQL export.")
    parser.add_argument("output", type=Path, help="New private SQL file for TiDB.")
    args = parser.parse_args()

    with args.source.open("rb") as source:
        if any(DATABASE_SELECTION.match(line.lstrip()) for line in source):
            parser.error("Export a single schema without Include Create Schema so you can select the TiDB target.")
        source.seek(0)
        try:
            output = args.output.open("xb")
        except FileExistsError:
            parser.error("Choose a new output filename. Existing files are preserved.")
        table_count = removed = 0
        try:
            with output:
                for line in source:
                    if TABLE_LOCK.fullmatch(line.strip()):
                        removed += 1
                        continue
                    table_count += line.startswith(b"CREATE TABLE ")
                    output.write(line)
        except OSError:
            args.output.unlink(missing_ok=True)
            raise

    print(f"Prepared {table_count} tables for TiDB. Removed {removed} table-lock statements.")


if __name__ == "__main__":
    main()
