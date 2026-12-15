// E-mail du code d'émargement : le code ET le lien de la feuille à signer.
// Le conseiller peut envoyer le code seul depuis le CRM ; sans le lien, le
// stagiaire n'aurait nulle part où saisir son code.
const esc = (s: unknown) =>
  String(s ?? "").replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]!));

export function emailCode(e: { prenom: string; formation: string; code: string; lien: string; jours: number }) {
  const texte = (code: string, mention: string[] = []) => [
    `Bonjour ${e.prenom},`,
    "",
    `Voici votre code d'émargement pour la formation « ${e.formation} » : ${code}`,
    ...mention,
    "",
    `Ouvrez votre feuille d'émargement, puis saisissez ce code : ${e.lien}`,
    "",
    `Ce code reste valable ${e.jours} jours : vous pouvez émarger les demi-journées suivies même après coup, si vous n'avez pas eu accès à votre messagerie pendant la formation.`,
    "",
    "Conservez ce message jusqu'à la fin de votre formation.",
    "",
    "L'équipe Aissociate",
  ].join("\n");

  const html = `
        <p>Bonjour ${esc(e.prenom)},</p>
        <p>Voici votre code d'émargement pour la formation «&nbsp;<strong>${esc(e.formation)}</strong>&nbsp;» :</p>
        <p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:20px 0">${esc(e.code)}</p>
        <p>Ouvrez votre feuille d'émargement, puis saisissez ce code :</p>
        <p><a href="${esc(e.lien)}" style="background:#ea6a1e;color:#fff;padding:10px 18px;text-decoration:none">Signer ma feuille d'émargement</a></p>
        <p style="font-size:13px">Ou copiez ce lien : ${esc(e.lien)}</p>
        <p>Ce code reste valable <strong>${e.jours} jours</strong> : vous pouvez émarger les demi-journées
        suivies même après coup, si vous n'avez pas eu accès à votre messagerie pendant la formation.</p>
        <p style="color:#64748b;font-size:13px">Conservez ce message jusqu'à la fin de votre formation.</p>
        <p>L'équipe Aissociate</p>`;

  return {
    html,
    texte: texte(e.code),
    // Trace en Messagerie, sans le code : il vaut signature du stagiaire, personne
    // d'autre ne doit pouvoir le lire dans le CRM.
    trace: texte("••••••", ["(code masqué dans le CRM : seul le stagiaire le reçoit)"]),
  };
}
