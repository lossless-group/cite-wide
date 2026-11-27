import { App, TFile, TFolder, Notice } from 'obsidian';
import { addFileLink, obsidianLinker } from '../utils/fileLinks';
import { asNumber, asString, asStringArray, isRecord } from '../utils/coerce';
import type { CitationData } from './urlCitationService';
import { citationService, type CitationGroup } from './citationService';
import { DEFAULT_CITATION_TEMPLATE, citationFieldsFromFrontmatter, renderCitation } from '../utils/citationTemplate';

export interface SaveAllHexResult {
    saved: number;
    updated: number;
    errors: number;
}

export interface CitationMetadata {
    hexId: string;
    title: string | undefined;
    author: string | undefined;
    url: string | undefined;
    date: string | undefined;
    source: string | undefined;
    tags: string[];
    created: string;
    lastModified: string;
    referenceText: string | undefined;
    usageCount: number;
    filesUsedIn: string[];
}

export class CitationFileService {
    private _app: App | null = null;
    private citationsFolder: string = 'Citations';
    private citationTemplate = DEFAULT_CITATION_TEMPLATE;

    private get app(): App {
        if (!this._app) {
            throw new Error('CitationFileService not initialized — call initializeCitationFileService(app) first');
        }
        return this._app;
    }

    public setApp(app: App): void {
        this._app = app;
    }

    public setCitationsFolder(folderPath: string): void {
        this.citationsFolder = folderPath;
    }

    /** The template saved citations are written back out with. */
    public setCitationTemplate(template: string): void {
        this.citationTemplate = template.trim() ? template : DEFAULT_CITATION_TEMPLATE;
    }

    public getCitationsFolder(): string {
        return this.citationsFolder;
    }

    /**
     * Create a citation file with citation data directly from the Jina.ai Reader API.
     */
    public async createCitationFileWithData(
        hexId: string,
        citationData: CitationData,
        sourceFile?: string
    ): Promise<TFile | null> {
        try {
            await this.ensureCitationsFolder();
            const filepath = `${this.citationsFolder}/${hexId}.md`;

            const existing = this.app.vault.getAbstractFileByPath(filepath);
            if (existing instanceof TFile) {
                await this.app.fileManager.trashFile(existing);
            }

            const metadata = this.metadataFromCitationData(hexId, citationData, sourceFile);
            const file = await this.app.vault.create(filepath, this.buildBodyContent(metadata));
            await this.writeFrontmatter(file, metadata);

            new Notice(`Citation file created: ${hexId}.md`);
            return file;
        } catch (error) {
            console.error('Error creating citation file:', error);
            new Notice(`Error creating citation file: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }

    /**
     * Create a citation file from a free-form reference text + optional URL.
     */
    public async createCitationFile(
        hexId: string,
        referenceText?: string,
        url?: string,
        sourceFile?: string
    ): Promise<TFile | null> {
        try {
            await this.ensureCitationsFolder();
            const filepath = `${this.citationsFolder}/${hexId}.md`;

            const existing = this.app.vault.getAbstractFileByPath(filepath);
            if (existing instanceof TFile) {
                await this.updateCitationUsage(existing, sourceFile, referenceText, url);
                return existing;
            }

            const extracted = this.extractMetadataFromReference(referenceText, url);
            const metadata = this.metadataFromExtracted(hexId, extracted, sourceFile);
            const file = await this.app.vault.create(filepath, this.buildBodyContent(metadata, referenceText));
            await this.writeFrontmatter(file, metadata);

            new Notice(`Citation file created: ${hexId}.md`);
            return file;
        } catch (error) {
            console.error('Error creating citation file:', error);
            new Notice(`Error creating citation file: ${error instanceof Error ? error.message : String(error)}`);
            return null;
        }
    }

    /**
     * Increment usage count and append the source file to filesUsedIn.
     * Atomic via Obsidian's processFrontMatter API; no manual YAML emission.
     */
    public async updateCitationUsage(
        citationFile: TFile,
        sourceFile?: string,
        referenceText?: string,
        url?: string
    ): Promise<void> {
        try {
            // A citation file can exist before its footnote has text: "Insert
            // hex citation" creates it on insert. Backfill empty fields from the
            // footnote when one is available; never overwrite filled ones.
            const extracted = referenceText ? this.extractMetadataFromReference(referenceText, url) : {};
            await this.app.fileManager.processFrontMatter(citationFile, (fm: Record<string, unknown>) => {
                if (referenceText && !asString(fm['referenceText'])) {
                    fm['referenceText'] = referenceText;
                    for (const key of ['url', 'title', 'author', 'date', 'source'] as const) {
                        const value = extracted[key];
                        if (typeof value === 'string' && value && !asString(fm[key])) fm[key] = value;
                    }
                }
                fm['usageCount'] = (asNumber(fm['usageCount']) ?? 0) + 1;
                fm['lastModified'] = new Date().toISOString();
                // Wikilinks, so Obsidian keeps them correct through renames; legacy paths are upgraded.
                fm['filesUsedIn'] = addFileLink(asStringArray(fm['filesUsedIn']), sourceFile, obsidianLinker(this.app, citationFile.path));
            });
        } catch (error) {
            console.error('Error updating citation usage:', error);
        }
    }

    /**
     * Read citation metadata via Obsidian's metadata cache, coercing each
     * field through the boundary helpers so inconsistent shapes from
     * hand-edited frontmatter don't crash the plugin.
     */
    public getCitationMetadata(file: TFile): CitationMetadata | null {
        const cache = this.app.metadataCache.getFileCache(file);
        if (!cache || !isRecord(cache.frontmatter)) return null;
        const fm = cache.frontmatter;
        const hexId = asString(fm['hexId']);
        if (!hexId) return null;
        const now = new Date().toISOString();
        return {
            hexId,
            title: asString(fm['title']),
            author: asString(fm['author']),
            url: asString(fm['url']),
            date: asString(fm['date']),
            source: asString(fm['source']),
            tags: asStringArray(fm['tags']),
            created: asString(fm['created']) ?? now,
            lastModified: asString(fm['lastModified']) ?? now,
            referenceText: asString(fm['referenceText']),
            usageCount: asNumber(fm['usageCount']) ?? 0,
            filesUsedIn: asStringArray(fm['filesUsedIn']),
        };
    }

    /**
     * Find the first citation whose `url` field matches the given URL.
     */
    public findCitationByUrl(url: string): CitationMetadata | null {
        for (const file of this.getAllCitationFiles()) {
            const metadata = this.getCitationMetadata(file);
            if (metadata && metadata.url === url) return metadata;
        }
        return null;
    }

    /**
     * Get the assembled footnote-formatted citation text for a hex ID.
     */
    public getCitationText(hexId: string): string | null {
        const file = this.app.vault.getAbstractFileByPath(`${this.citationsFolder}/${hexId}.md`);
        if (!(file instanceof TFile)) return null;
        const fm = this.app.metadataCache.getFileCache(file)?.frontmatter;
        if (!isRecord(fm) || !asString(fm['hexId'])) return null;
        // The whole frontmatter, so a promoted citation's authors, publisher,
        // and publisher_url reach the template, not just the light fields.
        return `[^${hexId}]: ${renderCitation(this.citationTemplate, citationFieldsFromFrontmatter(fm))}`;
    }

    /**
     * List all markdown citation files under the citations folder, recursively.
     */
    public getAllCitationFiles(): TFile[] {
        const folder = this.app.vault.getAbstractFileByPath(this.citationsFolder);
        if (!(folder instanceof TFolder)) return [];
        const files: TFile[] = [];
        const walk = (current: TFolder): void => {
            for (const child of current.children) {
                if (child instanceof TFile && child.extension === 'md') {
                    files.push(child);
                } else if (child instanceof TFolder) {
                    walk(child);
                }
            }
        };
        walk(folder);
        return files;
    }

    /**
     * Walk a document's content, find every hex citation group, and persist
     * it as a citation file. Hex groups whose file already exists get an
     * usageCount increment via updateCitationUsage instead of being recreated.
     *
     * Numeric citations are skipped — they aren't canonical yet (convert
     * them to hex first via the Convert command).
     */
    public async saveAllHexCitationsFromContent(
        content: string,
        sourceFile?: string
    ): Promise<SaveAllHexResult> {
        const groups = citationService.extractCitations(content);
        let saved = 0;
        let updated = 0;
        let errors = 0;

        for (const group of groups) {
            if (!group.number.startsWith('hex_')) continue;
            const outcome = await this.saveHexCitationGroup(group, sourceFile);
            if (outcome === 'saved') saved++;
            else if (outcome === 'updated') updated++;
            else errors++;
        }

        return { saved, updated, errors };
    }

    /**
     * Persist a single hex citation group as a citation file. If a file with
     * this hex already exists, increments its usageCount instead of recreating.
     * Returns 'error' if the group has no reference-section line to read
     * citation text from.
     */
    public async saveHexCitationGroup(
        group: CitationGroup,
        sourceFile: string | undefined
    ): Promise<'saved' | 'updated' | 'error'> {
        const hexId = group.number.replace('hex_', '');
        const filepath = `${this.citationsFolder}/${hexId}.md`;
        const existing = this.app.vault.getAbstractFileByPath(filepath);

        const referenceMatch = group.matches.find(m => m.isReferenceSource === true);
        const referenceText = referenceMatch?.lineContent
            .replace(/^\s*\[\^[a-z0-9]+\]:\s*/i, '')
            .trim();
        const urlMatch = referenceText?.match(/https?:\/\/[^\s)]+/);
        const url = urlMatch ? urlMatch[0] : undefined;

        if (existing instanceof TFile) {
            await this.updateCitationUsage(existing, sourceFile, referenceText, url);
            return 'updated';
        }

        if (!referenceText) return 'error';

        const file = await this.createCitationFile(hexId, referenceText, url, sourceFile);
        return file ? 'saved' : 'error';
    }

    /**
     * Compose the footnote-formatted citation text from metadata.
     */
    public assembleCitationText(metadata: CitationMetadata): string {
        const body = renderCitation(this.citationTemplate, {
            title: metadata.title,
            url: metadata.url,
            authors: metadata.author ? [metadata.author] : [],
            date: metadata.date,
            publisher: metadata.source,
        });
        return `[^${metadata.hexId}]: ${body}`;
    }

    private async writeFrontmatter(file: TFile, metadata: CitationMetadata): Promise<void> {
        await this.app.fileManager.processFrontMatter(file, (fm: Record<string, unknown>) => {
            fm['hexId'] = metadata.hexId;
            fm['title'] = metadata.title ?? '';
            fm['author'] = metadata.author ?? '';
            fm['url'] = metadata.url ?? '';
            fm['date'] = metadata.date ?? '';
            fm['source'] = metadata.source ?? '';
            fm['tags'] = metadata.tags;
            fm['created'] = metadata.created;
            fm['lastModified'] = metadata.lastModified;
            fm['referenceText'] = metadata.referenceText ?? '';
            fm['usageCount'] = metadata.usageCount;
            fm['filesUsedIn'] = metadata.filesUsedIn;
        });
    }

    private metadataFromCitationData(
        hexId: string,
        citationData: CitationData,
        sourceFile: string | undefined
    ): CitationMetadata {
        const now = new Date().toISOString();
        return {
            hexId,
            title: citationData.title || undefined,
            author: citationData.author,
            url: citationData.url || undefined,
            date: citationData.date,
            source: citationData.siteName,
            tags: [],
            created: now,
            lastModified: now,
            referenceText: undefined,
            usageCount: 1,
            filesUsedIn: addFileLink([], sourceFile, obsidianLinker(this.app, `${this.citationsFolder}/${hexId}.md`)),
        };
    }

    private metadataFromExtracted(
        hexId: string,
        extracted: Partial<CitationMetadata>,
        sourceFile: string | undefined
    ): CitationMetadata {
        const now = new Date().toISOString();
        return {
            hexId,
            title: extracted.title,
            author: extracted.author,
            url: extracted.url,
            date: extracted.date,
            source: extracted.source,
            tags: extracted.tags ?? [],
            created: now,
            lastModified: now,
            referenceText: extracted.referenceText,
            usageCount: 1,
            filesUsedIn: addFileLink([], sourceFile, obsidianLinker(this.app, `${this.citationsFolder}/${hexId}.md`)),
        };
    }

    private extractMetadataFromReference(
        referenceText?: string,
        url?: string
    ): Partial<CitationMetadata> {
        const metadata: Partial<CitationMetadata> = {};

        if (url) {
            metadata.url = url;
            const hostname = this.safeHostname(url);
            if (hostname) metadata.source = hostname;
        }

        if (referenceText) {
            const titleMatch = referenceText.match(/\[([^\]^]+)\]\s*\(https?:\/\/[^\s]+\)/);
            if (titleMatch && titleMatch[1]) metadata.title = titleMatch[1];

            const authorPatterns = [
                /by\s+([^,.]+)/i,
                /author[:\s]+([^,.]+)/i,
                /written\s+by\s+([^,.]+)/i,
            ];
            for (const pattern of authorPatterns) {
                const match = referenceText.match(pattern);
                if (match && match[1]) {
                    metadata.author = match[1].trim();
                    break;
                }
            }

            const datePatterns = [
                /(\d{4})/,
                /(\d{1,2}\/\d{1,2}\/\d{4})/,
                /(\d{1,2}-\d{1,2}-\d{4})/,
            ];
            for (const pattern of datePatterns) {
                const match = referenceText.match(pattern);
                if (match && match[1]) {
                    metadata.date = match[1];
                    break;
                }
            }
        }

        return metadata;
    }

    private buildBodyContent(metadata: CitationMetadata, referenceText?: string): string {
        let content = '';
        if (referenceText) {
            content += `# ${metadata.title || 'Citation'}\n\n`;
            content += `## Reference\n\n${referenceText}\n\n`;
        } else {
            content += `# Citation ${metadata.hexId}\n\n`;
        }
        content += `## Usage\n\nThis citation has been used ${metadata.usageCount} time(s).\n\n`;
        if (metadata.url) {
            content += `## Source\n\n[${metadata.url}](${metadata.url})\n\n`;
        }
        content += `## Notes\n\nAdd your notes about this citation here.\n\n`;
        return content;
    }

    private safeHostname(url: string): string | undefined {
        try {
            return new URL(url).hostname.replace(/^www\./, '');
        } catch {
            return undefined;
        }
    }

    private async ensureCitationsFolder(): Promise<void> {
        const folder = this.app.vault.getAbstractFileByPath(this.citationsFolder);
        if (!folder) {
            await this.app.vault.createFolder(this.citationsFolder);
        }
    }
}

export const citationFileService = new CitationFileService();

export function initializeCitationFileService(app: App): void {
    citationFileService.setApp(app);
}
