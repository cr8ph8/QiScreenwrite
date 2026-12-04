// Kept identical in QiScreenwrite and QiMovi so a transferred draft can be
// correlated even though each workspace assigns its own record version/hash.
import { createHash } from 'node:crypto';
import { buildScreenplayIndex } from './screenplay-index.mjs';

const schemaVersion = 'https://movielabs.com/omc/json/schema/v2.8';
export const omcSha256 = value => createHash('sha256').update(value, 'utf8').digest('hex');
export const omcReference = (type, ...parts) => ({
  identifier: [{ identifierScope: 'Quotient Intelligent', identifierValue: `${type}/${omcSha256(JSON.stringify(parts))}` }],
});
export const omcEntity = (entityType, reference, fields) => ({ schemaVersion, entityType, ...reference, ...fields });
export const omcMetadata = value => [{ domain: 'quotientintelligent.com', namespace: 'omc-export-v1', value }];
export const omcRecord = ({ id, version, sha256 }) => ({ id, version, sha256 });

export function screenplayOmc({ title, identity, sourceSha256, body, revision, app }) {
  const work = omcReference('work', identity);
  const context = omcReference('screenplay-context', identity, sourceSha256);
  const script = omcReference('screenplay', identity, sourceSha256);
  const scenes = typeof body === 'string' ? buildScreenplayIndex(body).scenes : [];
  const sceneRefs = scenes.map(scene => omcReference('narrative-scene', identity, sourceSha256, scene.index));
  const characterRefs = new Map();
  const entities = [
    omcEntity('CreativeWork', work, {
      creativeWorkType: 'creativeWork',
      creativeWorkTitle: [{ title, titleType: 'internal' }],
      Context: [context],
    }),
    omcEntity('Context', context, {
      contextType: 'narrative',
      ForEntity: [work],
      has: { Asset: [script], ...(scenes.length ? { NarrativeScene: sceneRefs } : {}) },
    }),
    omcEntity('Asset', script, {
      name: title,
      assetFC: { functionalType: 'script' },
      Context: [context],
      customData: omcMetadata({ app, sourceSha256, ...(revision ? { revision } : {}) }),
    }),
  ];

  for (const [index, scene] of scenes.entries()) {
    const sceneRef = sceneRefs[index];
    const sceneContext = omcReference('narrative-context', identity, sourceSha256, scene.index);
    const characters = scene.characters.map(name => {
      if (!characterRefs.has(name)) {
        const character = omcReference('character-cue', identity, name);
        characterRefs.set(name, character);
        entities.push(omcEntity('Character', character, { characterName: { fullName: name, scriptName: name } }));
      }
      return characterRefs.get(name);
    });
    entities.push(omcEntity('NarrativeScene', sceneRef, {
      name: scene.heading,
      narrativeType: 'narrativeScene',
      ...(scene.sourceSceneNumber ? { sceneNumber: scene.sourceSceneNumber } : {}),
      slugline: [{ text: scene.heading }],
      Context: [sceneContext],
      customData: omcMetadata({ ordinal: scene.index, sourceSha256 }),
    }));
    entities.push(omcEntity('Context', sceneContext, {
      contextType: 'narrative',
      ForEntity: [sceneRef],
      ...(characters.length ? { features: { Character: characters } } : {}),
    }));
  }
  return { entities, work, script, sceneRefs };
}

export function savedDraftOmc(record, app) {
  return screenplayOmc({
    title: record.data.title,
    identity: record.id,
    sourceSha256: omcSha256(record.data.body),
    body: record.data.body,
    revision: omcRecord(record),
    app,
  });
}

export function omcDraftRequest(params) {
  const expected = ['draftId', 'version', 'sha256'];
  const id = params.get('draftId');
  const version = params.get('version');
  const sha256 = params.get('sha256');
  if (!expected.every(key => params.getAll(key).length === 1) || [...params].length !== expected.length
    || !/^screenplay-draft:[A-Za-z0-9._:-]{1,143}$/.test(id ?? '')
    || !/^[1-9][0-9]{0,9}$/.test(version ?? '') || !/^[a-f0-9]{64}$/.test(sha256 ?? '')) {
    return null;
  }
  return { id, version: Number(version), sha256 };
}
