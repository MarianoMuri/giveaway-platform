// Lo que un sorteo necesita antes de abrir la venta (el backend valida lo mismo: sales.js).
// Las bases y condiciones son un texto fijo del sitio: el sorteo puede traer un texto propio, pero no es obligatorio.
export const MIN_TERMS_CHARS = 100;

export function missingBeforeOpening() {
  return [];
}
