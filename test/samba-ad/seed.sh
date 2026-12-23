#!/bin/sh
# Fictional directory data. Includes the shapes that break naive LDAP code:
# commas and non-ASCII in names, nested groups, large groups, disabled and expired accounts.
set -eu
BASE="DC=example,DC=test"
ou() { samba-tool ou add "$1,$BASE" >/dev/null; }
ou "OU=Staff"; ou "OU=IT,OU=Staff"; ou "OU=Sales,OU=Staff"; ou "OU=Finance & Legal,OU=Staff"
ou "OU=Groups"; ou "OU=Workstations"; ou "OU=Service Accounts"

add() { samba-tool user add "$1" "$ADMIN_PASSWORD" --given-name="$2" --surname="$3" \
  --userou="$4" --job-title="$5" --department="$6" --mail-address="$1@example.test" >/dev/null; }
add a.admin    Anna  Admin    "OU=IT,OU=Staff" "Domain administrator" IT
add o.operator Oskar Operator "OU=IT,OU=Staff" "Help desk"            IT
add r.reader   Rita  Reader   "OU=IT,OU=Staff" "Auditor"              IT
add j.berzins  Jānis Bērziņš  "OU=Sales,OU=Staff" "Sales manager" Sales
add s.obrien   Sean  "O'Brien" "OU=Finance & Legal,OU=Staff" "Accountant" Finance
add d.disabled Dana  Disabled "OU=Sales,OU=Staff" "Former employee" Sales
add e.expired  Emil  Expired  "OU=Sales,OU=Staff" "Contractor" Sales
samba-tool user disable d.disabled >/dev/null
samba-tool user setexpiry e.expired --days=0 >/dev/null
# Filler accounts in one transaction: one samba-tool process per user takes minutes.
i=1
while [ "$i" -le 60 ]; do
  n=$(printf '%03d' "$i")
  printf 'dn: CN=Test User %s,OU=Sales,OU=Staff,%s\nobjectClass: user\nsAMAccountName: user%s\nuserPrincipalName: user%s@example.test\ngivenName: Test\nsn: User %s\ndisplayName: Test User %s\ndepartment: Sales\nmail: user%s@example.test\n\n' \
    "$n" "$BASE" "$n" "$n" "$n" "$n" "$n"
  i=$((i + 1))
done > /tmp/users.ldif
ldbadd -H /var/lib/samba/private/sam.ldb /tmp/users.ldif >/dev/null

for g in "Help Desk" "App Readers" "Sales Team" "All Staff" "VPN Users" "Nested Admins"; do
  samba-tool group add "$g" --groupou="OU=Groups" >/dev/null
done
samba-tool group addmembers "Domain Admins" a.admin >/dev/null
samba-tool group addmembers "Domain Admins" "Nested Admins" >/dev/null
samba-tool group addmembers "Help Desk" o.operator >/dev/null
samba-tool group addmembers "App Readers" r.reader >/dev/null
samba-tool group addmembers "Sales Team" j.berzins,user001,user002,user003 >/dev/null
samba-tool group addmembers "All Staff" "Sales Team,s.obrien" >/dev/null
for c in WS-001 WS-002 WS-003 SRV-FILE01; do
  samba-tool computer add "$c" --computerou="OU=Workstations" >/dev/null
done

# A common name with a comma, as Exchange-style directories create them.
ldbadd -H /var/lib/samba/private/sam.ldb >/dev/null <<LDIF
dn: CN=Last\\, First,OU=Sales,OU=Staff,$BASE
objectClass: user
sAMAccountName: l.first
userPrincipalName: l.first@example.test
givenName: First
sn: Last
displayName: Last, First
LDIF

# Service account the application binds with.
samba-tool user add svc-adm "$ADMIN_PASSWORD" --userou="OU=Service Accounts" >/dev/null
samba-tool group addmembers "Domain Admins" svc-adm >/dev/null
echo "seed complete"
