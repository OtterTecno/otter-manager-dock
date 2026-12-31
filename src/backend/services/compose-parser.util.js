// ESM
// Pure-Node Docker Compose YAML parser (zero external dependencies, no eval/exec).

function stripInlineComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
    } else if (ch === '"' && !inSingle && line[i - 1] !== '\\') {
      inDouble = !inDouble;
    } else if (ch === '#' && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1])) {
        return line.slice(0, i).trimEnd();
      }
    }
  }
  return line.trimEnd();
}

function parseScalar(raw) {
  const val = String(raw ?? '').trim();
  if (val === '' || val === '~' || val === 'null') return null;
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (
    (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
    (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
  ) {
    return val.slice(1, -1);
  }
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  if (val.startsWith('[') && val.endsWith(']')) {
    const inner = val.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  if (val === '{}') return {};
  return val;
}

function splitKeyValue(text) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle && text[i - 1] !== '\\') inDouble = !inDouble;
    else if (ch === ':' && !inSingle && !inDouble) {
      const next = text[i + 1];
      if (next === undefined || next === ' ' || next === '\t') {
        const key = text.slice(0, i).trim().replace(/^['"]|['"]$/g, '');
        const rest = text.slice(i + 1).trim();
        return { key, rest };
      }
    }
  }
  return null;
}

export function parseComposeYaml(yamlText) {
  const rawLines = String(yamlText || '').replace(/\r\n/g, '\n').split('\n');
  const tokens = [];

  for (let i = 0; i < rawLines.length; i += 1) {
    const noComment = stripInlineComment(rawLines[i]);
    if (!noComment.trim()) continue;
    const indent = noComment.match(/^ */)[0].length;
    if (noComment.includes('\t') && /^\s*\t/.test(noComment)) {
      throw new Error(`Línea ${i + 1}: usa espacios en lugar de tabuladores en YAML.`);
    }
    tokens.push({ lineNum: i + 1, indent, text: noComment.trim() });
  }

  let cursor = 0;

  function parseBlock(minIndent) {
    if (cursor >= tokens.length || tokens[cursor].indent < minIndent) {
      return null;
    }

    const first = tokens[cursor];
    const blockIndent = first.indent;

    // Sequence (list)
    if (first.text === '-' || first.text.startsWith('- ')) {
      const arr = [];
      while (cursor < tokens.length && tokens[cursor].indent === blockIndent) {
        const tok = tokens[cursor];
        if (tok.text !== '-' && !tok.text.startsWith('- ')) break;
        const itemText = tok.text.slice(1).trim();
        cursor += 1;

        if (!itemText) {
          arr.push(parseBlock(blockIndent + 1));
          continue;
        }

        const kv = splitKeyValue(itemText);
        if (kv) {
          const obj = {};
          if (kv.rest !== '') {
            obj[kv.key] = parseScalar(kv.rest);
          } else {
            obj[kv.key] = parseBlock(blockIndent + 2);
          }
          if (cursor < tokens.length && tokens[cursor].indent > blockIndent) {
            const extra = parseBlock(tokens[cursor].indent);
            if (extra && typeof extra === 'object' && !Array.isArray(extra)) {
              Object.assign(obj, extra);
            }
          }
          arr.push(obj);
        } else {
          arr.push(parseScalar(itemText));
        }
      }
      return arr;
    }

    // Mapping (object)
    const obj = {};
    while (cursor < tokens.length && tokens[cursor].indent === blockIndent) {
      const tok = tokens[cursor];
      if (tok.text === '-' || tok.text.startsWith('- ')) break;
      const kv = splitKeyValue(tok.text);
      if (!kv) {
        throw new Error(`Línea ${tok.lineNum}: sintaxis YAML inválida ("${tok.text}")`);
      }
      cursor += 1;

      if (kv.rest !== '') {
        obj[kv.key] = parseScalar(kv.rest);
      } else if (cursor < tokens.length && tokens[cursor].indent > blockIndent) {
        obj[kv.key] = parseBlock(tokens[cursor].indent);
      } else {
        obj[kv.key] = {};
      }
    }
    return obj;
  }

  const parsed = parseBlock(0);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El archivo YAML debe definir un objeto raíz (ej. services:).');
  }
  if (!parsed.services || typeof parsed.services !== 'object' || Array.isArray(parsed.services)) {
    throw new Error('El docker-compose.yml debe incluir una sección "services:" con al menos un servicio.');
  }
  if (Object.keys(parsed.services).length === 0) {
    throw new Error('La sección "services:" no puede estar vacía.');
  }
  return parsed;
}

/**
 * Replaces standard Docker Compose `${VAR}` and `${VAR:-default}` placeholders
 * using the stack's resolved `.env` map (plain vars + Vault-backed secrets).
 */
export function interpolateEnvVariables(yamlText, envMap = {}) {
  if (!yamlText.includes('${')) return yamlText;
  return yamlText.replace(
    /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g,
    (full, key, fallback) => {
      if (Object.prototype.hasOwnProperty.call(envMap, key) && envMap[key] !== undefined && envMap[key] !== '') {
        return String(envMap[key]);
      }
      if (fallback !== undefined) {
        return String(fallback);
      }
      return full;
    }
  );
}

/**
 * Replaces `{{secret.namespace.KEY}}` and `{{secret.KEY}}` placeholders in YAML
 * using SecretVaultService at deploy time (never mutating stored YAML).
 */
export function interpolateVaultSecrets(yamlText, stackName, secretVaultService) {
  if (!secretVaultService || !yamlText.includes('{{secret.')) {
    return yamlText;
  }

  const cache = new Map();
  const getNsMap = (ns) => {
    if (!cache.has(ns)) {
      cache.set(ns, secretVaultService.resolveNamespaceMap(ns));
    }
    return cache.get(ns);
  };

  return yamlText.replace(/\{\{secret\.([a-zA-Z0-9_.-]+)\}\}/g, (_match, expr) => {
    const parts = expr.split('.');
    let ns = stackName || 'global';
    let key = expr;
    if (parts.length >= 2) {
      ns = parts[0];
      key = parts.slice(1).join('.');
    }
    const map = getNsMap(ns);
    if (!(key in map)) {
      throw new Error(`Secreto no encontrado en el Vault: {{secret.${expr}}}`);
    }
    return String(map[key]);
  });
}

/**
 * Topologically orders services according to `depends_on` so dependencies start first.
 */
export function orderServicesByDependsOn(servicesMap) {
  const names = Object.keys(servicesMap);
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(name) {
    if (visited.has(name)) return;
    if (visiting.has(name)) {
      throw new Error(`Dependencia circular detectada en depends_on (${name})`);
    }
    visiting.add(name);
    const svc = servicesMap[name] || {};
    const deps = Array.isArray(svc.depends_on)
      ? svc.depends_on
      : svc.depends_on && typeof svc.depends_on === 'object'
        ? Object.keys(svc.depends_on)
        : [];
    for (const dep of deps) {
      if (servicesMap[dep]) visit(dep);
    }
    visiting.delete(name);
    visited.add(name);
    ordered.push(name);
  }

  for (const name of names) {
    visit(name);
  }
  return ordered;
}
