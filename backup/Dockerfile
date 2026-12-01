# Copia diaria de la base: pg_dump → cifrado → Google Drive.
# Corre como trabajo programado (cron) dentro de Railway, por la red privada: la base no se expone a internet.
FROM postgres:18
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-requests openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backup.sh subir_a_drive.py ./
RUN chmod 755 backup.sh
# La imagen de postgres arranca un servidor: acá solo se necesita el cliente
ENTRYPOINT []
USER nobody
CMD ["/app/backup.sh"]
