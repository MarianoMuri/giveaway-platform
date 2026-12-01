#!/usr/bin/env bash
# Copia de la base → cifrado AES-256 → Google Drive. Pensado para correr como cron en Railway.
#
# Variables (en Railway, nunca en el repositorio):
#   DATABASE_URL         URL interna de Postgres (referencia al servicio Postgres)
#   BACKUP_PASSPHRASE    clave de cifrado (guardarla también en un gestor de contraseñas)
#   GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN
#   BACKUP_RETENTION_DAYS  (opcional, 30 por defecto)
set -euo pipefail

: "${DATABASE_URL:?Falta DATABASE_URL}"
: "${BACKUP_PASSPHRASE:?Falta BACKUP_PASSPHRASE}"

dir="$(mktemp -d)"
trap 'rm -rf "$dir"' EXIT
archivo="$dir/respaldo-$(date -u +%F-%H%M).dump"

pg_dump "$DATABASE_URL" --format=custom --no-owner --file="$archivo"

# La copia tiene que poder leerse y no estar vacía
pg_restore --list "$archivo" > /dev/null
if [ "$(stat -c %s "$archivo")" -lt 10000 ]; then
  echo "La copia pesa demasiado poco: no se sube." >&2
  exit 1
fi

openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt \
  -pass env:BACKUP_PASSPHRASE -in "$archivo" -out "$archivo.enc"
rm -f "$archivo"

python3 /app/subir_a_drive.py "$archivo.enc" "${BACKUP_RETENTION_DAYS:-30}"
