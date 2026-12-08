/** Short labels for aspect blocks in compact UI (tooltips, chips). */
export function sectionShortLabel(title: string): string {
  const map: Record<string, string> = {
    Defensivos: "Defensivo",
    "Disciplina e Erros": "Disciplina e Erros",
    Aéreo: "Aéreo",
    Passes: "Passe",
    "Dribles e Condução": "Condução",
    "Ações com bola": "Ações c/ bola",
    Cruzamentos: "Cruzam.",
    "Passes Finais e Ofensividade": "Passe final",
    "Pré Assistências e xA": "Pré-assist",
    "Passes Criativos": "Criativos",
    "Passes Finais": "Passe final",
    "Condução e Drible": "Condução",
    Ofensividade: "Ofensivo",
    Finalização: "Finalização",
    "Duelos Aéreos": "Aéreo",
    "Ações Terminais": "Ações terminais",
    Verticalidade: "Verticalidade",
    "Gols e xG": "Finalização",
    "Passes Chave e Área": "Passe final",
  };
  return map[title] ?? title;
}
