# Disposable Active Directory domain controller for smoke tests. Never use it in production.
FROM debian:13-slim
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      samba-ad-dc samba-ad-provision samba-dsdb-modules samba-vfs-modules winbind krb5-user ldb-tools openssl \
 && rm -rf /var/lib/apt/lists/* /etc/samba/smb.conf
COPY entrypoint.sh seed.sh /
RUN chmod +x /entrypoint.sh /seed.sh
EXPOSE 389 636
CMD ["/entrypoint.sh"]
