declare const __BUILD_ID__: string;
export const BUILD_ID = __BUILD_ID__;

/**
 * Le navigateur peut garder l'ancienne page en cache plusieurs minutes.
 * On interroge version.json sans cache : si une version plus récente est
 * publiée, on recharge la page sur la nouvelle.
 */
export async function checkForUpdate(): Promise<boolean> {
  if (import.meta.env.DEV) return false;
  try {
    const res = await fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const { build } = (await res.json()) as { build: string };
    if (build && build !== BUILD_ID) {
      // Rafraîchit la page d'accueil dans le cache du navigateur, puis recharge
      // la même adresse : le lien d'origine reste toujours à jour.
      await fetch(location.pathname, { cache: 'reload' });
      location.reload();
      return true;
    }
  } catch {
    // Hors ligne : on garde la version actuelle.
  }
  return false;
}

/** Vérifie au lancement, quand on revient sur l'onglet, et toutes les 30 secondes. */
export function watchForUpdates(): void {
  // Nettoie les anciennes adresses du type ?v=... pour garder le lien d'origine.
  const params = new URLSearchParams(location.search);
  if (params.has('v')) {
    params.delete('v');
    const q = params.toString();
    history.replaceState(null, '', location.pathname + (q ? `?${q}` : ''));
  }
  void checkForUpdate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  });
  setInterval(() => void checkForUpdate(), 30_000);
}
