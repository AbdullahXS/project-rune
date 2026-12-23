#!/bin/sh
# Database dump plus uploaded files. Written under a temporary name, verified, then renamed,
# so a file called rune-*.dump is always complete.
set -eu
dir=${BACKUP_PATH:-/backups}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p "$dir"
pg_dump --format=custom --no-owner --file="$dir/.partial.dump"
pg_restore --list "$dir/.partial.dump" >/dev/null
if [ -d "${FILES_PATH:-/data}/storage" ]; then
  tar -cz -C "${FILES_PATH:-/data}" -f - storage > "$dir/.partial.tar.gz"
  mv "$dir/.partial.tar.gz" "$dir/rune-$stamp-files.tar.gz"
fi
mv "$dir/.partial.dump" "$dir/rune-$stamp.dump"
find "$dir" -name 'rune-*' -type f -mtime "+${KEEP_DAYS:-14}" -delete
echo "backup complete: rune-$stamp"
