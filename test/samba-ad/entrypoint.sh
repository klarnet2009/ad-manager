#!/bin/sh
# Provisions the domain example.test on first start, seeds it, then runs Samba in the foreground.
set -eu
: "${ADMIN_PASSWORD:?set ADMIN_PASSWORD}"
if [ ! -f /var/lib/samba/private/sam.ldb ]; then
  samba-tool domain provision --realm=EXAMPLE.TEST --domain=EXAMPLE \
    --server-role=dc --dns-backend=SAMBA_INTERNAL --adminpass="$ADMIN_PASSWORD" \
    --option="vfs objects=dfs_samba4 acl_xattr xattr_tdb"
  /seed.sh
fi
exec samba --foreground --no-process-group --debug-stdout
