import { describe, expect, it } from "vitest";
import { emailCode } from "./email_code";

const lien = "https://aissociate.re/emargement/jeton-123";
const m = emailCode({ prenom: "Hugues", formation: "IA <officiel>", code: "482913", lien, jours: 7 });

describe("e-mail du code d'émargement", () => {
  it("contient le code et le lien de la feuille", () => {
    for (const corps of [m.html, m.texte]) {
      expect(corps).toContain("482913");
      expect(corps).toContain(lien);
    }
    expect(m.html).toContain(`href="${lien}"`);
    expect(m.html).toContain("IA &lt;officiel&gt;");
  });

  it("masque le code dans la trace de la Messagerie", () => {
    expect(m.trace).not.toContain("482913");
    expect(m.trace).toContain(lien);
  });
});
