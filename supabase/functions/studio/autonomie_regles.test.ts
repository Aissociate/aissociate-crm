import { describe, expect, it } from "vitest";
import {
  ACTIONS_AUTONOMES, autonomieActive, choisirPourAccord, cleAutonomie, debutJourReunion, estAccordOral, nettoyerReglage,
  peutAgirSeul, PLAFOND_DEFAUT, PLAFOND_MAX, REGLAGE_DEFAUT, type Reglage,
} from "./autonomie_regles.ts";
import { deciderLivrable, type Db } from "./livrables.ts";

const INTERNES = ["patron@exemple.re", "associe@exemple.re"];
const mail = (a: string[], plus: Record<string, unknown> = {}) => ({ type: "gmail_envoyer", a, objet: "Devis", corps: "Bonjour, voici le devis.", ...plus });

describe("mode autonome : réglage", () => {
  it("est éteint par défaut", () => {
    expect(autonomieActive(REGLAGE_DEFAUT)).toBe(false);
    expect(nettoyerReglage(null)).toEqual({ actions: {}, plafond_jour: PLAFOND_DEFAUT, accord_chat: true });
    expect(peutAgirSeul(REGLAGE_DEFAUT, { type: "drive_creer_document", titre: "Note", contenu: "…" }, "lea", { faitesAujourdhui: 0 }))
      .toEqual({ autonome: false, raison: "mode autonome éteint" });
  });
  it("ne garde que les actions connues et les agents de l'équipe", () => {
    const r = nettoyerReglage({
      actions: { drive_document: null, mail_reponse: ["lea", "inconnu", "lea"], mailing_envoyer: null, agenda_rdv: ["inconnu"], reseaux_publication: ["lea", "hugo"], drive_fichier: "oui" },
      plafond_jour: 5000, accord_chat: false,
    }, ["lea", "hugo"]);
    expect(r.actions).toEqual({ drive_document: null, mail_reponse: ["lea"], reseaux_publication: null });
    expect(r.plafond_jour).toBe(PLAFOND_MAX);
    expect(r.accord_chat).toBe(false);
    expect(nettoyerReglage({ plafond_jour: 0 }).plafond_jour).toBe(PLAFOND_DEFAUT);
  });
  it("a un catalogue sans doublon", () => {
    expect(new Set(ACTIONS_AUTONOMES.map((a) => a.cle)).size).toBe(ACTIONS_AUTONOMES.length);
  });
});

describe("mode autonome : quelle règle pour quelle action", () => {
  it("classe les e-mails : interne, réponse, nouveau", () => {
    expect(cleAutonomie(mail(["Patron@exemple.re"]), INTERNES)).toEqual({ cle: "mail_interne" });
    expect(cleAutonomie(mail(["client@ailleurs.fr"], { reponse_a_id: "m1" }), INTERNES)).toEqual({ cle: "mail_reponse" });
    expect(cleAutonomie(mail(["client@ailleurs.fr"]), INTERNES)).toEqual({ cle: "mail_nouveau" });
    // Un tiers en copie d'un e-mail interne : ce n'est plus un e-mail interne.
    expect(cleAutonomie(mail(["patron@exemple.re"], { cc: ["tiers@ailleurs.fr"] }), INTERNES)).toEqual({ cle: "mail_nouveau" });
  });
  it("refuse toujours pièces jointes, envois larges et sujets d'argent", () => {
    expect(cleAutonomie(mail(["a@x.fr"], { pieces: [{ nom: "contrat.pdf" }] }), INTERNES)).toHaveProperty("refus");
    expect(cleAutonomie(mail(["a@x.fr", "b@x.fr", "c@x.fr", "d@x.fr"]), INTERNES)).toHaveProperty("refus");
    expect(cleAutonomie(mail(["a@x.fr"], { corps: "Merci de faire le virement sur ce nouvel IBAN." }), INTERNES)).toHaveProperty("refus");
    expect(cleAutonomie(mail(["patron@exemple.re"], { corps: "Voici le mot de passe du compte." }), INTERNES)).toHaveProperty("refus");
    expect(cleAutonomie(mail([]), INTERNES)).toHaveProperty("refus");
  });
  it("laisse à la validation ce qui n'est pas au catalogue", () => {
    for (const type of ["mailing_envoyer", "mcp_appel", "api_appel", "routine_creer", "routine_activer", "qualiopi_envoyer", "blog_publier", undefined]) {
      expect(cleAutonomie({ type }), String(type)).toHaveProperty("refus");
    }
    expect(cleAutonomie({ type: "agenda_creer", titre: "Point", participants: ["x@y.fr"] })).toHaveProperty("refus");
    expect(cleAutonomie({ type: "agenda_creer", titre: "Point", participants: [] })).toEqual({ cle: "agenda_rdv" });
  });
  it("respecte l'action choisie, l'agent autorisé et le plafond du jour", () => {
    const r: Reglage = { actions: { mail_reponse: ["lea"], drive_document: null }, plafond_jour: 2, accord_chat: true };
    const reponse = mail(["client@ailleurs.fr"], { reponse_a_id: "m1" });
    expect(peutAgirSeul(r, reponse, "lea", { internes: INTERNES, faitesAujourdhui: 0 })).toEqual({ autonome: true, cle: "mail_reponse" });
    expect(peutAgirSeul(r, reponse, "hugo", { internes: INTERNES, faitesAujourdhui: 0 }).autonome).toBe(false);
    expect(peutAgirSeul(r, mail(["client@ailleurs.fr"]), "lea", { internes: INTERNES, faitesAujourdhui: 0 }).autonome).toBe(false);
    expect(peutAgirSeul(r, { type: "drive_creer_document", titre: "Note", contenu: "…" }, "hugo", { faitesAujourdhui: 1 }).autonome).toBe(true);
    expect(peutAgirSeul(r, { type: "drive_creer_document", titre: "Note", contenu: "…" }, "hugo", { faitesAujourdhui: 2 }).autonome).toBe(false);
  });
  it("compte le jour à l'heure de La Réunion", () => {
    expect(debutJourReunion(new Date("2026-12-07T21:30:00Z"))).toBe("2026-12-07T20:00:00.000Z");
    expect(debutJourReunion(new Date("2026-12-07T19:30:00Z"))).toBe("2026-12-06T20:00:00.000Z");
  });
});

describe("accord donné dans la conversation", () => {
  it("reconnaît un accord sans réserve", () => {
    for (const m of ["c'est ok envoi stp", "Ok, envoie !", "vas-y envoie", "Oui tu peux l'envoyer", "Parfait Léa, publie", "je valide", "Validé", "go", "c'est bon, envoie le mail maintenant"]) {
      expect(estAccordOral(m, ["Léa"]), m).toBe(true);
    }
  });
  it("ne prend pour un accord ni une question, ni une réserve, ni une consigne", () => {
    for (const m of [
      "ok", "merci", "c'est envoyé", "tu peux l'envoyer ?", "n'envoie pas", "ok mais change l'objet", "envoie-le demain", "envoie à Paul",
      "envoie plutôt la version courte", "super merci de m'envoyer le courriel", "attends avant d'envoyer", "",
      "ok envoie " + "s'il te plait ".repeat(12),
    ]) {
      expect(estAccordOral(m, ["Léa"]), m).toBe(false);
    }
  });
  const A = { id: "88e7c4db-0000-4000-8000-000000000001", titre: "E-mail — Devis" };
  const B = { id: "12ab34cd-0000-4000-8000-000000000002", titre: "Publication LinkedIn" };
  it("valide la seule proposition en attente, sinon demande laquelle", () => {
    expect(choisirPourAccord("c'est ok envoi stp", [A])).toEqual({ valider: A });
    expect(choisirPourAccord("c'est ok envoi stp", [A, B])).toEqual({ demander: [A, B] });
    expect(choisirPourAccord("c'est ok envoi stp", [])).toBeNull();
    expect(choisirPourAccord("peux-tu raccourcir ?", [A])).toBeNull();
  });
  it("suit la référence citée, et ne valide rien si elle est inconnue", () => {
    expect(choisirPourAccord("valide L-12AB34CD", [A, B])).toEqual({ valider: B });
    expect(choisirPourAccord("valide L-ffffffff", [A, B])).toBeNull();
  });
});

describe("décision par une règle d'autonomie (livrables.ts)", () => {
  /** Base minimale : un livrable « à valider » porteur d'une action. */
  function base() {
    const ligne: Record<string, unknown> = { id: "l1", statut: "a_valider", titre: "E-mail", agent_id: "lea", action: { type: "gmail_envoyer" } };
    const filtre = (maj?: Record<string, unknown>) => {
      const conds: [string, unknown][] = [];
      const ok = () => conds.every(([c, v]) => c === "workspace_id" || ligne[c] === v);
      const f: Record<string, unknown> = {
        eq: (c: string, v: unknown) => { conds.push([c, v]); return f; },
        select: () => f,
        maybeSingle: () => Promise.resolve({ data: ok() ? { ...ligne } : null, error: null }),
        then: (res: (v: unknown) => unknown) => {
          const touche = ok();
          if (touche && maj) Object.assign(ligne, maj);
          return Promise.resolve({ data: touche ? [{ id: ligne.id }] : [], error: null }).then(res);
        },
      };
      return f;
    };
    const db = { from: () => ({ select: () => filtre(), update: (v: Record<string, unknown>) => filtre(v) }) } as unknown as Db;
    return { db, ligne };
  }
  const deps = () => {
    const journal: { acteur: string; action: string; detail?: Record<string, unknown> }[] = [];
    let executions = 0;
    return {
      journal, executions: () => executions,
      deps: {
        executer: () => { executions++; return Promise.resolve({ ok: true as const, lien: "https://exemple.re/x", id: "x" }); },
        journaliser: (e: { acteur: string; action: string; detail?: Record<string, unknown> }) => { journal.push(e); return Promise.resolve(); },
      },
    };
  };

  it("valide et exécute au nom de la règle, en le notant au journal", async () => {
    const { db, ligne } = base(); const d = deps();
    const r = await deciderLivrable(db, "w1", { acteur: "autonome:lea", proprietaire: false, regle: "mail_reponse" }, { id: "l1", statut: "valide" }, d.deps);
    expect(r).toEqual({ ok: true, execute: true, lien: "https://exemple.re/x" });
    expect(ligne.statut).toBe("publie");
    expect(ligne.decide_par).toBe("autonome:lea");
    expect(d.executions()).toBe(1);
    expect(d.journal[0]).toMatchObject({ acteur: "autonome:lea", action: "livrable_valide", detail: { regle: "mail_reponse" } });
  });
  it("refuse toute autre décision sans propriétaire : pas de règle, pas le bon acteur, ou un refus", async () => {
    for (const [decideur, statut] of [
      [{ acteur: "autonome:lea", proprietaire: false }, "valide"],
      [{ acteur: "client:membre@exemple.re", proprietaire: false, regle: "mail_reponse" }, "valide"],
      [{ acteur: "autonome:lea", proprietaire: false, regle: "mail_reponse" }, "refuse"],
    ] as const) {
      const { db, ligne } = base(); const d = deps();
      const r = await deciderLivrable(db, "w1", decideur, { id: "l1", statut, raison: "autre" }, d.deps);
      expect(r).toMatchObject({ statut: 403 });
      expect(ligne.statut).toBe("a_valider");
      expect(d.executions()).toBe(0);
    }
  });
});
