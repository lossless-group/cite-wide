// cite-wide/src/settings/CiteWideSettings.ts
import type { App, Setting, SettingDefinitionItem } from 'obsidian';
import { PluginSettingTab } from 'obsidian';
import type CiteWidePlugin from '../../main';
import { urlCitationService } from '../services/urlCitationService';
import { citationFileService } from '../services/citationFileService';
import { DEFAULT_CITATION_TEMPLATE, renderCitation } from '../utils/citationTemplate';

export interface CiteWideSettings {
    jinaApiKey: string;
    citationsFolder: string;
    autoSaveUrlCitations: boolean;
    /** How every citation line is written; see src/utils/citationTemplate.ts. */
    citationTemplate: string;
}

export const DEFAULT_SETTINGS: CiteWideSettings = {
    jinaApiKey: '',
    citationsFolder: 'Citations',
    autoSaveUrlCitations: false,
    citationTemplate: DEFAULT_CITATION_TEMPLATE,
};

/** A sample citation the settings tab renders with the current template. */
export const SAMPLE_CITATION = {
    title: '7 Powers',
    url: 'https://7powers.com/',
    authors: ['Hamilton Helmer'],
    date: '2016-03-01',
    publisher: 'Deep Strategy',
    publisher_url: 'https://deepstrategy.com/',
};

type SettingKey = keyof CiteWideSettings;

function isSettingKey(key: string): key is SettingKey {
    return Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, key);
}

// Built on Obsidian 1.13's declarative settings API: Obsidian renders these
// definitions and indexes them for settings search. There is no display()
// override. Controls bind to top-level keys of plugin.settings via
// getControlValue / setControlValue below.
export class CiteWideSettingTab extends PluginSettingTab {
    plugin: CiteWidePlugin;
    /** The Preview row, re-described as the template is typed. */
    private previewSetting: Setting | null = null;

    constructor(app: App, plugin: CiteWidePlugin) {
        super(app, plugin);
        this.plugin = plugin;
    }

    getControlValue(key: string): unknown {
        return isSettingKey(key) ? this.plugin.settings[key] : undefined;
    }

    async setControlValue(key: string, value: unknown): Promise<void> {
        const settings = this.plugin.settings;
        switch (key) {
            case 'jinaApiKey': {
                const apiKey = typeof value === 'string' ? value : '';
                settings.jinaApiKey = apiKey;
                urlCitationService.setApiKey(apiKey);
                break;
            }
            case 'citationsFolder': {
                const folder = typeof value === 'string' ? value : '';
                settings.citationsFolder = folder;
                citationFileService.setCitationsFolder(folder);
                break;
            }
            case 'autoSaveUrlCitations':
                settings.autoSaveUrlCitations = value === true;
                break;
            case 'citationTemplate': {
                const template = typeof value === 'string' && value.trim() ? value : DEFAULT_CITATION_TEMPLATE;
                settings.citationTemplate = template;
                urlCitationService.setCitationTemplate(template);
                citationFileService.setCitationTemplate(template);
                this.previewSetting?.setDesc(this.previewText());
                break;
            }
            default:
                return;
        }
        await this.plugin.saveSettings();
        // The API key status rows' `visible` predicates depend on the key.
        // refreshDomState() toggles them in place without a re-render, so
        // typing in the key field keeps focus.
        if (key === 'jinaApiKey') this.refreshDomState();
    }

    /** The sample citation, written with the current template. */
    previewText(): string {
        return `[^a1b2c3]: ${renderCitation(this.plugin.settings.citationTemplate, SAMPLE_CITATION)}`;
    }

    getSettingDefinitions(): SettingDefinitionItem[] {
        const hasApiKey = () => this.plugin.settings.jinaApiKey.trim().length > 0;
        return [
            {
                name: 'Jina.ai API key (optional)',
                desc: 'Enter your Jina.ai API key to avoid rate limits. Get your key from https://jina.ai/. Leave empty to use without authentication.',
                control: { type: 'text', key: 'jinaApiKey', placeholder: 'Enter your API key (optional)' },
            },
            {
                name: 'API key status',
                desc: '✅ API key configured - URL citation extraction with rate limit protection',
                visible: hasApiKey,
            },
            {
                name: 'API key status',
                desc: '⚠️ No API key configured - URL citation extraction works but may hit rate limits',
                visible: () => !hasApiKey(),
            },
            {
                type: 'group',
                heading: 'Citation format',
                items: [
                    {
                        name: 'Citation template',
                        desc: 'How every citation line is written: URL extracts, saved citation files, and "Copy citation for this note". Tokens: {date} (or {date:MMMM D, YYYY}), {authors} (or {authors:givenName surName|, }), {author} for the first only, {title}, {subtitle}, {url}, {publisher}, {publisher_url}, and any other frontmatter field by name, like {isbn_13}. A sentence whose values are all missing is left out, and a link with no address becomes plain text. Clear it to restore the default.',
                        control: { type: 'textarea', key: 'citationTemplate', placeholder: DEFAULT_CITATION_TEMPLATE, rows: 3 },
                    },
                    {
                        name: 'Preview',
                        render: setting => {
                            this.previewSetting = setting;
                            setting.setDesc(this.previewText());
                            return () => { this.previewSetting = null; };
                        },
                    },
                ],
            },
            {
                name: 'Citations folder',
                desc: 'Folder where citation files will be stored for Dataview integration.',
                control: { type: 'text', key: 'citationsFolder', placeholder: 'Citations' },
            },
            {
                name: 'Auto-save URL citations',
                desc: 'Automatically save citations extracted from URLs as citation files in the citations folder. When off (default), URL extracts only update the document. Use the "Save all hex citations to citation files" command or the per-citation save button in the citations modal to canonicalize specific citations.',
                control: { type: 'toggle', key: 'autoSaveUrlCitations' },
            },
            {
                type: 'group',
                heading: 'How to use URL citation extraction',
                items: [
                    { name: '1. Highlight a URL', desc: 'Select a URL in your document.' },
                    { name: '2. Run the command', desc: 'Run "Extract citation from URL" from the command palette (Ctrl/Cmd + P).' },
                    { name: '3. The URL becomes a reference', desc: 'The URL is replaced with a citation reference like [^a1b2c3].' },
                    { name: '4. The citation is added', desc: 'A properly formatted citation is added to the footnotes section.' },
                    {
                        name: 'Example',
                        desc: 'URL: https://bobsbeenreading.com/2016/05/08/originals-by-adam-grant/ becomes: [^1b34df]: 2022, Mar. "[Originals, by Adam Grant | Bob\'s Books](https://bobsbeenreading.com/2016/05/08/originals-by-adam-grant/)" Bob Holfeld. [Bob\'s Been Reading](https://bobsbeenreading.com/).',
                    },
                ],
            },
        ];
    }
}
