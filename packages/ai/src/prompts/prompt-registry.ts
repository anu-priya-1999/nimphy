import { AiPromptInvalidError } from '../errors/ai-error';
import { MEMO_DRAFT_V1_TEMPLATE } from './memo-draft-v1';
import type { PromptTemplate } from './types';

const PROMPT_ID_REGEX = /^[a-z0-9_.-]{1,64}$/;
const SEMVER_REGEX = /^(\d+)\.(\d+)\.(\d+)$/;

function parseSemverTuple(version: string): readonly [number, number, number] {
  const match = SEMVER_REGEX.exec(version);
  if (!match) {
    throw new AiPromptInvalidError(`Invalid prompt version "${version}": expected SemVer X.Y.Z`, {
      version,
    });
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemverDesc(a: string, b: string): number {
  const [aMaj, aMin, aPatch] = parseSemverTuple(a);
  const [bMaj, bMin, bPatch] = parseSemverTuple(b);
  if (aMaj !== bMaj) return bMaj - aMaj;
  if (aMin !== bMin) return bMin - aMin;
  return bPatch - aPatch;
}

export interface PromptVersionMetadata {
  readonly id: string;
  readonly version: string;
  readonly description: string;
}

/**
 * Immutable registry of versioned prompt templates keyed by (id, version).
 */
export class PromptRegistry {
  private readonly templates = new Map<string, PromptTemplate<unknown>>();
  private readonly versionsById = new Map<string, string[]>();
  private frozen = false;

  get isFrozen(): boolean {
    return this.frozen;
  }

  freeze(): this {
    this.frozen = true;
    return this;
  }

  register<T>(template: PromptTemplate<T>): this {
    if (this.frozen) {
      throw new AiPromptInvalidError('Cannot register prompt template on a frozen PromptRegistry');
    }
    if (!PROMPT_ID_REGEX.test(template.id)) {
      throw new AiPromptInvalidError(`Invalid prompt template id: "${template.id}"`, {
        id: template.id,
      });
    }
    parseSemverTuple(template.version);

    const compositeKey = `${template.id}@${template.version}`;
    if (this.templates.has(compositeKey)) {
      throw new AiPromptInvalidError(`Duplicate prompt template "${compositeKey}"`, {
        id: template.id,
        version: template.version,
      });
    }

    this.templates.set(compositeKey, template as PromptTemplate<unknown>);
    const versions = this.versionsById.get(template.id) ?? [];
    versions.push(template.version);
    versions.sort(compareSemverDesc);
    this.versionsById.set(template.id, versions);
    return this;
  }

  has(id: string, version?: string): boolean {
    if (version !== undefined) {
      return this.templates.has(`${id}@${version}`);
    }
    return this.versionsById.has(id);
  }

  get<T = unknown>(id: string, version?: string): PromptTemplate<T> {
    if (typeof id !== 'string' || id.trim().length === 0) {
      throw new AiPromptInvalidError('Prompt template id must be a non-empty string');
    }

    if (version !== undefined) {
      const key = `${id}@${version}`;
      const found = this.templates.get(key);
      if (!found) {
        throw new AiPromptInvalidError(`Prompt template "${key}" not found`, { id, version });
      }
      return found as PromptTemplate<T>;
    }

    const versions = this.versionsById.get(id);
    if (!versions || versions.length === 0) {
      throw new AiPromptInvalidError(`Prompt template "${id}" not found`, { id });
    }
    const latestVersion = versions[0]!;
    return this.templates.get(`${id}@${latestVersion}`) as PromptTemplate<T>;
  }

  list(): readonly PromptVersionMetadata[] {
    const items: PromptVersionMetadata[] = [];
    const sortedIds = Array.from(this.versionsById.keys()).sort();
    for (const id of sortedIds) {
      const versions = this.versionsById.get(id) ?? [];
      for (const version of versions) {
        const tmpl = this.templates.get(`${id}@${version}`);
        if (tmpl) {
          items.push(
            Object.freeze({
              id: tmpl.id,
              version: tmpl.version,
              description: tmpl.description,
            }),
          );
        }
      }
    }
    return Object.freeze(items);
  }
}

export const DEFAULT_PROMPT_REGISTRY: PromptRegistry = new PromptRegistry()
  .register(MEMO_DRAFT_V1_TEMPLATE)
  .freeze();
