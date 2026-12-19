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
      const url = new URL(location.href);
      url.searchParams.set('v', build);
      location.replace(url.toString());
      return true;
    }
  } catch {
    // Hors ligne : on garde la version actuelle.
  }
  return false;
}

/** Vérifie au lancement, quand on revient sur l'onglet, et toutes les 2 minutes. */
export function watchForUpdates(): void {
  void checkForUpdate();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate();
  });
  setInterval(() => void checkForUpdate(), 120_000);
}
