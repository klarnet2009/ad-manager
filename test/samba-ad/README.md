# Disposable test domain

A Samba domain controller for `example.test` with fictional data, and a smoke
test that runs the main operations of AD Manager against it. Never use either
with a real directory.

1. Start the domain controller. It needs the host name `dc1`. The first start
   takes about a minute.

   ```bash
   docker build -t adm-samba test/samba-ad
   docker run -d --name adm-samba --hostname dc1 --privileged \
     -e ADMIN_PASSWORD='Choose-A-Test-Value-1' -p 127.0.0.1:1636:636 adm-samba
   docker logs -f adm-samba    # wait for "TLS self-signed keys generated OK"
   ```

2. Start AD Manager in another terminal, with a data directory of its own.

   ```bash
   npm ci && npm run build
   DATA_DIR=./data/smoke NEXTAUTH_SECRET="$(openssl rand -hex 32)" \
   LDAP_URL=ldaps://127.0.0.1:1636 LDAP_REJECT_UNAUTHORIZED=false \
   LDAP_BASE_DN=DC=example,DC=test LDAP_SEARCH_BASE=DC=example,DC=test \
   LDAP_BIND_DN=svc-adm@example.test LDAP_BIND_PASSWORD='Choose-A-Test-Value-1' \
   ALLOWED_LOGIN_GROUPS='Domain Admins,Help Desk,App Readers' \
   ADMIN_GROUPS='Domain Admins' OPERATOR_GROUPS='Help Desk' \
   npm start -- -H 127.0.0.1
   ```

3. Run the smoke test. Every line must begin with `ok`.

   ```bash
   BASE_URL=http://localhost:3000 LDAP_URL=ldaps://127.0.0.1:1636 \
   ADMIN_PASSWORD='Choose-A-Test-Value-1' node test/samba-ad/smoke.mjs
   ```

   The test signs in twice with an account that must be refused, so a third run
   within ten minutes can meet the sign-in limit. For a few seconds it sets
   `lockoutThreshold` of the test domain, to lock and unlock its own account.

CI runs the same steps as the job `smoke` (`.github/workflows/ci.yml`).

Accounts, all with the password from step 1: `a.admin` (admin), `o.operator`
(operator), `r.reader` (read-only). Remove the domain with
`docker rm -f adm-samba`.
