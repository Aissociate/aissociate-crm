# Mode vocal de l'assistant : étude comparative des modèles

Relevé du 28/12/2026, catalogue OpenRouter et bancs d'essai publics. Aucun de ces modèles n'a encore été écouté ni mesuré avec notre clé et nos voix.

## Choix retenu : un duo séparé

| Rôle | Modèle | Prix | Repli |
|---|---|---|---|
| Écoute | `mistralai/voxtral-small-transcribe-3-1` | 0,004 $/min | `openai/gpt-4o-mini-transcribe` |
| Réflexion | l'agent actuel du CRM (inchangé) | inchangé | inchangé |
| Voix | `mistralai/voxtral-mini-tts-3-1`, voix `fr_marie_neutral` | 13 $/M de caractères | `elevenlabs/eleven-v4-turbo`, puis la voix du navigateur |

Pour un échange type (8 secondes de question, 250 caractères de réponse), l'écoute et la voix coûtent environ 0,004 $. Le coût de l'agent s'y ajoute, comme pour un message écrit.

Pourquoi ce duo :

- l'agent garde ses outils, ses droits d'accès et la validation des actions ;
- le modèle d'écoute accepte une liste de noms à reconnaître (contacts, Qualiopi, AGEFICE…) ;
- la voix est la deuxième du classement consulté, avec des voix françaises et le prix le plus bas des cinq premières ;
- les deux modèles passent par le point d'accès « zdr » (sans conservation des données) de Mistral.

## Trois architectures

| Option | Avantage | Limite | Avis |
|---|---|---|---|
| Duo écoute + voix autour de l'agent | Outils et validations conservés, chaque brique remplaçable | Un court délai entre la question et la réponse | **Retenu** |
| Modèle audio tout-en-un (`openai/gpt-audio`) | Une seule brique | 32 $/M de jetons audio en entrée, 64 $/M en sortie ; il faudrait refaire l'agent | Écarté |
| Temps réel (GPT-Realtime, Gemini Live) | Le plus fluide | Accès encore en alpha sur OpenRouter, agent à refaire | À revoir quand l'accès sera stable |

## Écoute (transcription)

Erreur = part des mots mal transcrits en français propre, 12 extraits par langue (Techsy).

| Modèle | Prix/min | Erreur | Délai médian | Avis |
|---|---|---|---|---|
| Scribe v2 (ElevenLabs) | 0,0037 $ | 3,8 % | 0,77 s | Meilleur score mesuré ; première alternative |
| **Voxtral Small Transcribe 3.1** | 0,004 $ | 5,1 % (version 3) | non publié | **Retenu** |
| MAI-Transcribe-2.5 (Microsoft) | unité du prix non vérifiée | 5,1 % | 0,60 s | À surveiller |
| Voxtral Mini Transcribe 3.1 | 0,0035 $ | 7,0 % (version 3) | 0,53 s | Si la rapidité prime |
| gpt-transcribe (OpenAI) | 0,0045 $ | 7,9 % | 0,86 s | Correct |
| Universal-3.6 Pro (AssemblyAI) | 0,005 $ | 8,2 % | 0,36 s | Le plus rapide |
| Gemini 3.5 Transcribe | non relevé | 8,9 % | 2,22 s | Trop lent pour une conversation |
| Nova-3 (Deepgram) | 0,0043 $ | 11,7 % | 0,71 s | Moins bon en français |

Scribe v2 fait mieux sur ce test. Voxtral est préféré pour la liste de noms à reconnaître et l'absence de conservation des données. L'écart (1,3 point) repose sur peu d'extraits et sur la version précédente de Voxtral : il se tranche en essayant les deux avec vos voix.

## Voix (synthèse)

Score = préférence des auditeurs (Artificial Analysis), toutes langues confondues, pas spécifique au français.

| Modèle | Score | Prix/M car. | Avis |
|---|---|---|---|
| Qwen-Audio-3.1-TTS-Plus | 1367 | 30 $ | Premier, mais voix chinoises |
| **Voxtral 3.1 TTS** | 1349 | 13 $ | **Retenu** : voix françaises |
| Fish S3 Pro | 1346 | 15 $ | Très proche |
| Eleven v4 Turbo | 1345 | 40 $ | Repli |
| Eleven v4 | 1344 | 80 $ | Cher pour un gain nul au classement |
| Gemini 3.8 Flash TTS | 1289 | ~16,5 $ | En retrait |
| Inworld TTS-2 | 1281 | 20 $ | En retrait |

## Changer de modèle

Paramètres › IA : modèle d'écoute, modèle de voix et nom de voix. Champ vide = choix ci-dessus.

## Sources

- [Classement des voix, Artificial Analysis](https://artificialanalysis.ai/text-to-speech/leaderboard/provider-voice)
- [Comparatif de transcription, Techsy](https://techsy.io/en/blog/best-speech-to-text-apis)
- [OpenRouter : synthèse vocale](https://openrouter.ai/docs/guides/overview/multimodal/tts) et [transcription](https://openrouter.ai/docs/guides/overview/multimodal/stt)
