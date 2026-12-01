#!/usr/bin/env python3
"""Sube un archivo a una carpeta de Google Drive y borra las copias viejas.

Uso: subir_a_drive.py <archivo> <dias_a_conservar>

Variables de entorno (secretos de GitHub, nunca en el repositorio):
  GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN

Usa el permiso `drive.file`: la app solo ve y toca lo que ella misma creó
(la carpeta de copias y los archivos que sube), nada más del Drive.
"""
import os
import sys
import json
from datetime import datetime, timedelta, timezone

import requests

CARPETA = "Backups Sorteos Zona Norte (automático)"
PREFIJO = "respaldo-"
API = "https://www.googleapis.com/drive/v3"
UPLOAD = "https://www.googleapis.com/upload/drive/v3/files"


def token_de_acceso():
    r = requests.post(
        "https://oauth2.googleapis.com/token",
        data={
            "client_id": os.environ["GDRIVE_CLIENT_ID"],
            "client_secret": os.environ["GDRIVE_CLIENT_SECRET"],
            "refresh_token": os.environ["GDRIVE_REFRESH_TOKEN"],
            "grant_type": "refresh_token",
        },
        timeout=60,
    )
    r.raise_for_status()
    return r.json()["access_token"]


def carpeta_id(h):
    q = f"name = '{CARPETA}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
    r = requests.get(f"{API}/files", headers=h, params={"q": q, "fields": "files(id)"}, timeout=60)
    r.raise_for_status()
    archivos = r.json()["files"]
    if archivos:
        return archivos[0]["id"]
    r = requests.post(
        f"{API}/files",
        headers=h,
        json={"name": CARPETA, "mimeType": "application/vnd.google-apps.folder"},
        timeout=60,
    )
    r.raise_for_status()
    return r.json()["id"]


def subir(h, carpeta, ruta):
    meta = {"name": os.path.basename(ruta), "parents": [carpeta]}
    with open(ruta, "rb") as f:
        r = requests.post(
            f"{UPLOAD}?uploadType=multipart&fields=id,name,size",
            headers=h,
            files={
                "metadata": ("metadata", json.dumps(meta), "application/json; charset=UTF-8"),
                "file": (meta["name"], f, "application/octet-stream"),
            },
            timeout=600,
        )
    r.raise_for_status()
    return r.json()


def borrar_viejas(h, carpeta, dias):
    limite = datetime.now(timezone.utc) - timedelta(days=dias)
    q = f"'{carpeta}' in parents and name contains '{PREFIJO}' and trashed = false"
    r = requests.get(
        f"{API}/files", headers=h,
        params={"q": q, "fields": "files(id,name,createdTime)", "pageSize": 1000},
        timeout=60,
    )
    r.raise_for_status()
    borradas = 0
    for a in r.json()["files"]:
        creado = datetime.fromisoformat(a["createdTime"].replace("Z", "+00:00"))
        if creado < limite:
            requests.delete(f"{API}/files/{a['id']}", headers=h, timeout=60).raise_for_status()
            borradas += 1
    return borradas


def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    ruta, dias = sys.argv[1], int(sys.argv[2])
    h = {"Authorization": f"Bearer {token_de_acceso()}"}
    carpeta = carpeta_id(h)
    sube = subir(h, carpeta, ruta)
    print(f"Subido: {sube['name']} ({int(sube['size']) / 1024:.0f} KB)")
    # Solo después de subir bien la de hoy se limpian las de más de N días
    print(f"Copias viejas borradas: {borrar_viejas(h, carpeta, dias)}")


if __name__ == "__main__":
    main()
