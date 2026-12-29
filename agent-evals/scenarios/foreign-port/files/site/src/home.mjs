export const BANNER = "Livraison offerte dès 40 €";

export function renderHome() {
  return `<!doctype html><title>Accueil</title><aside role="status">${BANNER}</aside><main><h1>Papeterie</h1></main>`;
}
