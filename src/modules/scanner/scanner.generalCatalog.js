import { env } from '../../config/env.js';

const REQUEST_TIMEOUT_MS = 2000;

function isConfigured() {
  return Boolean(env.generalCatalog.apiKey);
}

async function requestJson(path, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${env.generalCatalog.baseUrl}${path}`, {
      ...options,
      signal: controller.signal,
      headers: {
        'x-general-key': env.generalCatalog.apiKey,
        ...(options?.headers || {})
      }
    });
    if (!response.ok) {
      return null;
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

// Manda el alta (solo codigo + nombre) a la base general compartida entre
// proyectos. Nunca debe romper el alta local: si GENERAL_CATALOG_API_KEY no
// esta configurada, o la llamada falla o tarda, se ignora en silencio.
export function feedGeneralCatalog(barcode, nombre) {
  if (!isConfigured()) {
    return;
  }
  requestJson('/feed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: 'laclaudia', barcode, name: nombre })
  }).catch(() => {});
}

// Pide un nombre sugerido para un codigo no encontrado en La Claudia. Devuelve
// null si no esta configurada la integracion, no hay sugerencia o falla algo.
export async function suggestGeneralCatalogName(barcode) {
  if (!isConfigured()) {
    return null;
  }
  try {
    const data = await requestJson(`/suggest/${encodeURIComponent(barcode)}`, { method: 'GET' });
    const name = String(data?.name || '').trim();
    return name || null;
  } catch {
    return null;
  }
}
