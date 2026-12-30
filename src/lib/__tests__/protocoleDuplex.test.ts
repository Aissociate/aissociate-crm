import { describe, expect, it } from 'vitest';
import { lireEvenement, messagePourAgent, resultatAppel, Transcription } from '../protocoleDuplex';

const lire = (o: unknown) => lireEvenement(JSON.stringify(o));

describe('lireEvenement', () => {
  it("lit un appel d'outil, arguments en objet, en texte ou illisibles", () => {
    const base = { event_type: 'function_call', call_id: 'c1', name: 'assistant_crm' };
    const attendu = { type: 'appel', id: 'c1', nom: 'assistant_crm', demande: 'Mes relances' };
    expect(lire({ ...base, arguments: { demande: ' Mes relances ' } })).toEqual(attendu);
    expect(lire({ ...base, arguments: '{"demande":"Mes relances"}' })).toEqual(attendu);
    expect(lire({ ...base, arguments: '{' })).toEqual({ ...attendu, demande: '' });
    expect(lire(base)).toEqual({ ...attendu, demande: '' });
  });
  it('lit un message reçu en binaire', () => {
    expect(lireEvenement(new TextEncoder().encode('{"event_type":"interaction.completed"}').buffer)).toEqual({ type: 'fin' });
  });
  it('distingue les interlocuteurs et ignore les transcriptions provisoires', () => {
    const e = { event_type: 'output.transcript.delta', transcript_id: 't', source: 'user', transcription_type: 'final', text: 'bonjour' };
    expect(lire(e)).toMatchObject({ type: 'paroles', de: 'utilisateur', texte: 'bonjour', final: false });
    expect(lire({ ...e, source: 'model' })).toMatchObject({ de: 'modele' });
    expect(lire({ ...e, transcription_type: 'interim' })).toBeNull();
  });
  it('signale fin, reconnexion et erreur ; ignore le reste', () => {
    expect(lire({ event_type: 'interaction.status_update', status: 'failed' })).toEqual({ type: 'fin' });
    expect(lire({ event_type: 'interaction.status_update', status: 'idle' })).toBeNull();
    expect(lire({ event_type: 'interaction.requires_reconnection' })).toEqual({ type: 'reconnexion' });
    expect(lire({ event_type: 'error', error: { message: 'x' } })).toEqual({ type: 'erreur', message: 'x' });
    expect(lire({ event_type: 'step.start' })).toBeNull();
    expect(lireEvenement('pas du json')).toBeNull();
    expect(lireEvenement('null')).toBeNull();
  });
});

describe('Transcription', () => {
  it('assemble les fragments sans répéter le texte final', () => {
    const t = new Transcription();
    t.ajouter('a', 'Quelles sont ', false);
    t.ajouter('a', 'mes relances', false);
    t.ajouter('a', 'Quelles sont mes relances ?', true);
    t.ajouter('b', 'Et demain ?', false);
    expect(t.ajouter('b', '', true)).toBe('Quelles sont mes relances ? Et demain ?');
    expect(t.vider()).toBe('Quelles sont mes relances ? Et demain ?');
    expect(t.texte()).toBe('');
  });
});

it('messagePourAgent : paroles jointes seulement si elles apportent quelque chose', () => {
  expect(messagePourAgent('Mes relances', 'Mes relances')).toBe('Mes relances');
  expect(messagePourAgent('Mes relances', 'euh mes relances')).toBe('Mes relances\n[Paroles transcrites : euh mes relances]');
});

it('resultatAppel : une réponse absente est une erreur, pas un silence', () => {
  expect(JSON.parse(resultatAppel('c', 'n', 'Deux relances.'))).toEqual({ event_type: 'function_result', call_id: 'c', name: 'n', is_error: false, result: { reponse: 'Deux relances.' } });
  expect(JSON.parse(resultatAppel('c', 'n', null))).toMatchObject({ is_error: true });
});
