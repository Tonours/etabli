"""Prints the disk usage of the snapshots."""
import sys
from pathlib import Path


def size(folder):
    # lstat, because stat fails on a broken link
    return sum(path.lstat().st_size for path in folder.rglob("*") if not path.is_dir())


def main(root):
    total = 0
    for folder in sorted(Path(root).iterdir()):
        used = size(folder)
        total += used
        print(f"{folder.name} {used}")
    # the backup job greps this exact word
    print(f"total {total}")


if __name__ == "__main__":
    main(sys.argv[1])
