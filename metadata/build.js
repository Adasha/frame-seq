// Writes the editor metadata in elements.js to dist/, in the format of each kind of editor.
import { readFileSync, writeFileSync } from 'node:fs';
import { ELEMENTS } from './elements.js';

const DOCS_URL = 'https://github.com/Adasha/frame-seq/blob/master/docs/';

const { name, version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

/** For VS Code: https://github.com/microsoft/vscode-html-languageservice/blob/main/docs/customData.md */
function getCustomData()
{
    const markdown = value => ({ kind: 'markdown', value });
    const getReferences = docs => [{ name: 'Documentation', url: DOCS_URL + docs }];
    return {
        version: 1.1,
        tags: Object.entries(ELEMENTS).map(([tag, element]) => ({
            name: tag,
            description: markdown(element.description),
            attributes: Object.entries(element.attributes).map(([attribute, info]) => ({
                name: attribute,
                // There is no field for the default.
                description: markdown(info.description + (info.default === undefined ? '' : `\n\nDefault: \`${info.default}\``)),
                // The built-in set for attributes that take no value.
                ...(info.type === 'boolean' && { valueSet: 'v' }),
                ...(info.values && {
                    values: Object.entries(info.values).map(([value, description]) => ({ name: value, description: markdown(description) }))
                }),
                references: getReferences(info.docs)
            })),
            references: getReferences(element.docs)
        }))
    };
}

/** For JetBrains editors: https://plugins.jetbrains.com/docs/intellij/polysymbols-web-types.html */
function getWebTypes()
{
    return {
        $schema: 'https://raw.githubusercontent.com/JetBrains/web-types/master/schema/web-types.json',
        name,
        version,
        'js-types-syntax': 'typescript',
        'description-markup': 'markdown',
        contributions: {
            html: {
                elements: Object.entries(ELEMENTS).map(([tag, element]) => ({
                    name: tag,
                    description: element.description,
                    'doc-url': DOCS_URL + element.docs,
                    attributes: Object.entries(element.attributes).map(([attribute, info]) => ({
                        name: attribute,
                        description: info.description,
                        'doc-url': DOCS_URL + info.docs,
                        value: {
                            type: info.type,
                            required: !(info.bare || info.type === 'boolean'),
                            default: info.default
                        },
                        ...(info.values && {
                            values: Object.entries(info.values).map(([value, description]) => ({ name: value, description }))
                        })
                    }))
                }))
            }
        }
    };
}

/** For other tools: https://github.com/webcomponents/custom-elements-manifest */
function getManifest()
{
    return {
        schemaVersion: '2.1.0',
        modules: Object.entries(ELEMENTS).map(([tag, element]) => {
            const path = `dist/${element.module}`;
            return {
                kind: 'javascript-module',
                path,
                declarations: [{
                    kind: 'class',
                    name: element.className,
                    description: element.description,
                    superclass: { name: 'HTMLElement' },
                    customElement: true,
                    tagName: tag,
                    attributes: Object.entries(element.attributes).map(([attribute, info]) => ({
                        name: attribute,
                        description: info.description,
                        type: { text: info.values ? Object.keys(info.values).map(value => `'${value}'`).join(' | ') : info.type },
                        default: info.default
                    }))
                }],
                exports: [{
                    kind: 'custom-element-definition',
                    name: tag,
                    declaration: { name: element.className, module: path }
                }]
            };
        })
    };
}

const files = {
    'frame-seq.html-data.json': getCustomData(),
    'web-types.json': getWebTypes(),
    'custom-elements.json': getManifest()
};
for(const [file, data] of Object.entries(files))
{
    writeFileSync(new URL(`../dist/${file}`, import.meta.url), `${JSON.stringify(data, null, 2)}\n`);
}
