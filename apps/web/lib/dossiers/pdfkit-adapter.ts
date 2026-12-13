import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { canonicalJson } from '@nimphy/domain';
import {
  DOSSIER_SCHEMA_VERSION,
  DossierRenderError,
  PDF_CONTENT_TYPE,
  computeLogicalPdfArtifactHash,
  computeSha256Prefixed,
  normalizeUntrustedText,
  type DossierDocument,
  type PdfPort,
  type PdfRenderMetadata,
  type PdfRenderRequest,
  type PdfRenderResult,
} from '@nimphy/documents';

export const PDFKIT_RENDERER_NAME = 'pdfkit' as const;
export const PDFKIT_RENDERER_VERSION = 'pdfkit@0.21.0/adapter@1.0.0' as const;
export const PDF_FONT_BUNDLE_VERSION = 'dejavu-fonts-ttf@2.37.3' as const;

const FONT_REGULAR_NAME = 'NimphySans';
const FONT_BOLD_NAME = 'NimphySansBold';
const FONT_MONO_NAME = 'NimphyMono';

interface FontFilePaths {
  readonly regular: string;
  readonly bold: string;
  readonly mono: string;
}

let cachedFontPaths: FontFilePaths | null = null;

function resolveFontDirectory(): string {
  const candidates = [
    path.resolve(process.cwd(), 'assets/fonts/dejavu-2.37.3'),
    path.resolve(process.cwd(), 'apps/web/assets/fonts/dejavu-2.37.3'),
    path.resolve(__dirname, '../../assets/fonts/dejavu-2.37.3'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'DejaVuSans.ttf'))) {
      return dir;
    }
  }
  throw new DossierRenderError('Bundled PDF font directory not found', {
    searchedCandidates: candidates.length,
  });
}

function loadBundledFontPaths(): FontFilePaths {
  if (cachedFontPaths !== null) {
    return cachedFontPaths;
  }
  const fontDir = resolveFontDirectory();
  cachedFontPaths = {
    regular: path.join(fontDir, 'DejaVuSans.ttf'),
    bold: path.join(fontDir, 'DejaVuSans-Bold.ttf'),
    mono: path.join(fontDir, 'DejaVuSansMono.ttf'),
  };
  return cachedFontPaths;
}

function safeText(value: string): string {
  return normalizeUntrustedText(value);
}

function parseControlledDate(createdAtIso: string): Date {
  const date = new Date(createdAtIso);
  if (typeof createdAtIso !== 'string' || Number.isNaN(date.getTime())) {
    throw new DossierRenderError('PDF render requires a valid controlled ISO-8601 timestamp');
  }
  return date;
}

function ensureSpace(doc: PDFKit.PDFDocument, requiredHeight: number): void {
  const bottomLimit = doc.page.height - doc.page.margins.bottom;
  if (doc.y + requiredHeight > bottomLimit) {
    doc.addPage();
  }
}

function drawSectionHeading(doc: PDFKit.PDFDocument, title: string): void {
  ensureSpace(doc, 42);
  doc.moveDown(0.5);
  doc
    .font(FONT_BOLD_NAME)
    .fontSize(12)
    .fillColor('#0F172A')
    .text(safeText(title), { align: 'left' });
  const ruleY = doc.y + 2;
  doc
    .moveTo(doc.page.margins.left, ruleY)
    .lineTo(doc.page.width - doc.page.margins.right, ruleY)
    .lineWidth(0.75)
    .strokeColor('#CBD5E1')
    .stroke();
  doc.y = ruleY + 6;
  doc.font(FONT_REGULAR_NAME).fontSize(9.5).fillColor('#1E293B');
}

function drawKeyValueRow(doc: PDFKit.PDFDocument, label: string, value: string): void {
  const labelWidth = 175;
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const valueWidth = contentWidth - labelWidth;
  const cleanLabel = safeText(label);
  const cleanValue = safeText(value);

  doc.font(FONT_BOLD_NAME).fontSize(9);
  const labelHeight = doc.heightOfString(cleanLabel, { width: labelWidth - 6 });
  doc.font(FONT_REGULAR_NAME).fontSize(9);
  const valueHeight = doc.heightOfString(cleanValue, { width: valueWidth });
  const rowHeight = Math.max(labelHeight, valueHeight) + 4;

  ensureSpace(doc, rowHeight);
  const startY = doc.y;
  const startX = doc.page.margins.left;

  doc
    .font(FONT_BOLD_NAME)
    .fontSize(9)
    .fillColor('#334155')
    .text(cleanLabel, startX, startY, { width: labelWidth - 6 });
  doc
    .font(FONT_REGULAR_NAME)
    .fontSize(9)
    .fillColor('#0F172A')
    .text(cleanValue, startX + labelWidth, startY, { width: valueWidth });

  doc.y = startY + rowHeight;
}

function drawTable(
  doc: PDFKit.PDFDocument,
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  colWidths: readonly number[],
): void {
  const startX = doc.page.margins.left;
  const padX = 4;
  const padY = 4;

  const drawHeader = () => {
    doc.font(FONT_BOLD_NAME).fontSize(8.5);
    const headerHeight =
      Math.max(
        ...headers.map((h, i) =>
          doc.heightOfString(safeText(h), { width: Math.max(20, (colWidths[i] ?? 60) - padX * 2) }),
        ),
      ) +
      padY * 2;
    ensureSpace(doc, headerHeight + 16);
    const headerY = doc.y;
    const totalWidth = colWidths.reduce((a, b) => a + b, 0);
    doc.rect(startX, headerY, totalWidth, headerHeight).fill('#F1F5F9');
    let x = startX;
    for (let i = 0; i < headers.length; i++) {
      const w = colWidths[i] ?? 60;
      doc
        .font(FONT_BOLD_NAME)
        .fontSize(8.5)
        .fillColor('#0F172A')
        .text(safeText(headers[i] ?? ''), x + padX, headerY + padY, {
          width: Math.max(20, w - padX * 2),
        });
      x += w;
    }
    doc.y = headerY + headerHeight;
  };

  drawHeader();

  for (let rIdx = 0; rIdx < rows.length; rIdx++) {
    const row = rows[rIdx] ?? [];
    doc.font(FONT_REGULAR_NAME).fontSize(8.5);
    const cellHeights = row.map((cell, i) =>
      doc.heightOfString(safeText(cell), { width: Math.max(20, (colWidths[i] ?? 60) - padX * 2) }),
    );
    const rowHeight = Math.max(14, ...cellHeights) + padY * 2;
    const bottomLimit = doc.page.height - doc.page.margins.bottom;
    if (doc.y + rowHeight > bottomLimit) {
      doc.addPage();
      drawHeader();
    }
    const rowY = doc.y;
    const totalWidth = colWidths.reduce((a, b) => a + b, 0);
    if (rIdx % 2 === 1) {
      doc.rect(startX, rowY, totalWidth, rowHeight).fill('#F8FAFC');
    }
    let x = startX;
    for (let i = 0; i < row.length; i++) {
      const w = colWidths[i] ?? 60;
      doc
        .font(FONT_REGULAR_NAME)
        .fontSize(8.5)
        .fillColor('#1E293B')
        .text(safeText(row[i] ?? ''), x + padX, rowY + padY, {
          width: Math.max(20, w - padX * 2),
        });
      x += w;
    }
    doc
      .moveTo(startX, rowY + rowHeight)
      .lineTo(startX + totalWidth, rowY + rowHeight)
      .lineWidth(0.4)
      .strokeColor('#E2E8F0')
      .stroke();
    doc.y = rowY + rowHeight;
  }
  doc.moveDown(0.4);
}

function drawBulletList(
  doc: PDFKit.PDFDocument,
  items: readonly string[],
  emptyText: string,
): void {
  if (items.length === 0) {
    ensureSpace(doc, 18);
    doc.font(FONT_REGULAR_NAME).fontSize(9).fillColor('#64748B').text(safeText(emptyText));
    return;
  }
  const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
  for (const item of items) {
    const line = `• ${safeText(item)}`;
    doc.font(FONT_REGULAR_NAME).fontSize(9);
    const h = doc.heightOfString(line, { width: contentWidth });
    ensureSpace(doc, h + 3);
    doc.fillColor('#1E293B').text(line, { width: contentWidth });
    doc.moveDown(0.15);
  }
}

function renderSection(
  doc: PDFKit.PDFDocument,
  sectionId: DossierDocument['presentation']['sectionOrder'][number],
  dossier: DossierDocument,
): void {
  const title = dossier.presentation.sectionTitles[sectionId] ?? sectionId;
  drawSectionHeading(doc, title);

  switch (sectionId) {
    case 'business_case_context': {
      drawKeyValueRow(doc, 'Case Title', dossier.businessCase.title);
      drawKeyValueRow(doc, 'Case ID', dossier.businessCase.caseId);
      drawKeyValueRow(doc, 'Revision ID', dossier.businessCase.revisionId);
      if (dossier.businessCase.revisionNo !== undefined) {
        drawKeyValueRow(doc, 'Revision Number', String(dossier.businessCase.revisionNo));
      }
      if (dossier.businessCase.inputsHash !== undefined) {
        drawKeyValueRow(doc, 'Inputs Hash', dossier.businessCase.inputsHash);
      }
      drawKeyValueRow(doc, 'Calculation Run ID', dossier.identity.runId);
      drawKeyValueRow(doc, 'Engine Version', dossier.identity.engineVersion);
      drawKeyValueRow(doc, 'As-Of Date', dossier.identity.asOf);
      drawKeyValueRow(doc, 'Results Hash', dossier.identity.resultsHash);
      drawKeyValueRow(doc, 'Dossier Schema', dossier.schemaVersion);
      break;
    }

    case 'executive_summary': {
      if (dossier.memo !== null) {
        ensureSpace(doc, 28);
        doc
          .font(FONT_REGULAR_NAME)
          .fontSize(9.5)
          .fillColor('#0F172A')
          .text(safeText(dossier.memo.content.summary));
        doc.moveDown(0.3);
        for (const section of dossier.memo.content.sections) {
          const headingLabel =
            Object.hasOwn(dossier.presentation.memoHeadingLabels, section.heading) &&
            typeof dossier.presentation.memoHeadingLabels[section.heading] === 'string'
              ? dossier.presentation.memoHeadingLabels[section.heading]!
              : section.heading;
          ensureSpace(doc, 24);
          doc.font(FONT_BOLD_NAME).fontSize(9.5).fillColor('#1E293B').text(safeText(headingLabel));
          for (const para of section.paragraphs) {
            ensureSpace(doc, 20);
            doc.font(FONT_REGULAR_NAME).fontSize(9).fillColor('#1E293B').text(safeText(para.text));
            doc.moveDown(0.2);
          }
        }
      } else {
        const beSummary = dossier.breakEven.reachable
          ? `Break-even reachable at ${dossier.breakEven.units} units (${dossier.breakEven.revenue.formatted}).`
          : `Break-even unreachable (${dossier.breakEven.unreachableReason}).`;
        ensureSpace(doc, 32);
        doc
          .font(FONT_REGULAR_NAME)
          .fontSize(9.5)
          .fillColor('#0F172A')
          .text(
            safeText(
              `Deterministic financial summary for "${dossier.businessCase.title}" (${dossier.ruleRef.marketplace}, ${dossier.ruleRef.format}, ${dossier.ruleRef.currency}). Base scenario net contribution: ${dossier.scenarios.base.netContribution.formatted} across ${dossier.scenarios.base.units} units. ${beSummary}`,
            ),
          );
      }
      break;
    }

    case 'calculation_inputs_and_provenance': {
      drawTable(
        doc,
        ['Input Field', 'Provenance'],
        dossier.provenance.map((p) => [p.field, p.provenance]),
        [320, 192],
      );
      break;
    }

    case 'rule_pack_identity': {
      drawKeyValueRow(doc, 'Rule Pack ID', dossier.ruleRef.id);
      drawKeyValueRow(doc, 'Pack Key', dossier.ruleRef.packKey);
      drawKeyValueRow(doc, 'Version', dossier.ruleRef.version);
      drawKeyValueRow(
        doc,
        'Marketplace / Format',
        `${dossier.ruleRef.marketplace} / ${dossier.ruleRef.format}`,
      );
      drawKeyValueRow(doc, 'Currency', dossier.ruleRef.currency);
      drawKeyValueRow(doc, 'Content Hash', dossier.ruleRef.contentHash);
      break;
    }

    case 'scenario_results': {
      const scenarios = [dossier.scenarios.low, dossier.scenarios.base, dossier.scenarios.high];
      drawTable(
        doc,
        [
          'Scenario',
          'Units',
          'List Price',
          'Revenue',
          'Gross Royalty',
          'Applicable Cost',
          'Net Contribution',
        ],
        scenarios.map((s) => [
          s.scenarioName.toUpperCase(),
          String(s.units),
          s.listPrice.formatted,
          s.revenue.formatted,
          s.grossRoyalty.formatted,
          s.applicableCost.formatted,
          s.netContribution.formatted,
        ]),
        [62, 50, 72, 82, 82, 82, 82],
      );
      drawKeyValueRow(
        doc,
        'Monotonic Ordering',
        `Inputs: ${String(dossier.scenarios.ordering.areInputsMonotonicallyOrdered)}, Totals: ${String(dossier.scenarios.ordering.areTotalsMonotonicallyOrdered)}`,
      );
      break;
    }

    case 'break_even_analysis': {
      drawKeyValueRow(doc, 'Break-Even Reachable', dossier.breakEven.reachable ? 'Yes' : 'No');
      drawKeyValueRow(doc, 'Fixed Cost', dossier.breakEven.fixedCost.formatted);
      drawKeyValueRow(
        doc,
        'Unit Contribution',
        dossier.breakEven.unitContribution === null
          ? 'Unavailable'
          : dossier.breakEven.unitContribution.formatted,
      );
      if (dossier.breakEven.reachable) {
        drawKeyValueRow(doc, 'Break-Even Units', String(dossier.breakEven.units));
        drawKeyValueRow(doc, 'Break-Even Revenue', dossier.breakEven.revenue.formatted);
      } else {
        drawKeyValueRow(doc, 'Unreachable Reason', dossier.breakEven.unreachableReason);
      }
      break;
    }

    case 'sensitivity_analysis': {
      drawKeyValueRow(doc, 'Ranking Metric', dossier.sensitivity.rankingMetric);
      if (dossier.sensitivity.rankedDrivers.length === 0) {
        drawBulletList(doc, [], 'No sensitivity drivers recorded.');
      } else {
        drawTable(
          doc,
          ['Rank', 'Driver', 'Perturbation', 'Lower Net', 'Upper Net', 'Impact Score'],
          dossier.sensitivity.rankedDrivers.map((d) => [
            String(d.rank),
            d.driver,
            d.perturbation,
            d.lowerNetContribution.formatted,
            d.upperNetContribution.formatted,
            d.impactScore.formatted,
          ]),
          [38, 134, 78, 86, 86, 90],
        );
      }
      break;
    }

    case 'evidence_and_missing_evidence': {
      ensureSpace(doc, 18);
      doc.font(FONT_BOLD_NAME).fontSize(9.5).fillColor('#334155').text('Missing Evidence');
      drawBulletList(doc, dossier.missingEvidence, 'No missing evidence warnings.');
      doc.moveDown(0.3);
      ensureSpace(doc, 18);
      doc.font(FONT_BOLD_NAME).fontSize(9.5).fillColor('#334155').text('Attached Evidence Items');
      if (dossier.evidenceItems.length === 0) {
        drawBulletList(doc, [], 'No evidence items attached.');
      } else {
        drawTable(
          doc,
          ['Kind', 'Field Path', 'Provenance', 'Summary', 'Source Ref'],
          dossier.evidenceItems.map((e) => [
            e.kind,
            e.fieldPath ?? '—',
            e.provenance,
            e.summary,
            e.sourceRef ?? '—',
          ]),
          [68, 84, 74, 166, 120],
        );
      }
      break;
    }

    case 'uncertainties_and_assumptions': {
      ensureSpace(doc, 18);
      doc
        .font(FONT_BOLD_NAME)
        .fontSize(9.5)
        .fillColor('#334155')
        .text('Inputs Marked Estimate or Assumption');
      drawBulletList(
        doc,
        dossier.estimatesAndAssumptions.map((e) => `${e.field}: ${e.provenance}`),
        'No inputs marked as estimate or assumption.',
      );
      if (dossier.uncertainties.length > 0) {
        doc.moveDown(0.2);
        ensureSpace(doc, 18);
        doc.font(FONT_BOLD_NAME).fontSize(9.5).fillColor('#334155').text('Uncertainties');
        drawBulletList(doc, dossier.uncertainties, '');
      }
      break;
    }

    case 'investigation_questions': {
      drawBulletList(
        doc,
        dossier.questionsToInvestigate,
        'No investigation questions recorded for this deterministic snapshot.',
      );
      break;
    }

    case 'required_disclaimers': {
      ensureSpace(doc, 32);
      doc
        .font(FONT_BOLD_NAME)
        .fontSize(9)
        .fillColor('#0F172A')
        .text(safeText(dossier.presentation.illustrativeNotice));
      doc.moveDown(0.2);
      doc
        .font(FONT_REGULAR_NAME)
        .fontSize(9)
        .fillColor('#334155')
        .text(safeText(dossier.disclaimer));
      break;
    }

    case 'trace_appendix': {
      if (dossier.trace === undefined) {
        drawBulletList(doc, [], 'Calculation trace not included in this snapshot.');
      } else {
        const serializedTrace = safeText(canonicalJson(dossier.trace));
        const contentWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
        doc.font(FONT_MONO_NAME).fontSize(7.5);
        const h = doc.heightOfString(serializedTrace, { width: contentWidth });
        ensureSpace(doc, Math.min(h + 8, 120));
        doc.fillColor('#334155').text(serializedTrace, { width: contentWidth });
      }
      break;
    }
  }
}

function fitSingleLineText(doc: PDFKit.PDFDocument, text: string, maxWidth: number): string {
  const singleLine = safeText(text)
    .replace(/[\r\n]+/g, ' ')
    .trim();
  if (doc.widthOfString(singleLine) <= maxWidth) {
    return singleLine;
  }
  const ellipsis = '…';
  let low = 0;
  let high = singleLine.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = `${singleLine.slice(0, mid).trimEnd()}${ellipsis}`;
    if (doc.widthOfString(candidate) <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? `${singleLine.slice(0, low).trimEnd()}${ellipsis}` : ellipsis;
}

function stampHeadersAndFooters(
  doc: PDFKit.PDFDocument,
  dossier: DossierDocument,
  rendererVersion: string,
  fontBundleVersion: string,
): void {
  const pageRange = doc.bufferedPageRange();
  const totalPages = pageRange.count;
  const originalPage = doc.page;
  const originalX = doc.x;
  const originalY = doc.y;

  try {
    for (let i = 0; i < totalPages; i++) {
      const page = doc.switchToPage(pageRange.start + i);
      const prevBottomMargin = page.margins.bottom;
      page.margins.bottom = 0;

      try {
        const pageWidth = page.width;
        const left = page.margins.left;
        const right = page.margins.right;
        const contentWidth = pageWidth - left - right;

        // Header (drawn without `width` so PDFKit's LineWrapper never triggers automatic page flow)
        doc.font(FONT_REGULAR_NAME).fontSize(7.5).fillColor('#64748B');
        const headerLeft = fitSingleLineText(
          doc,
          `Nimphy Dossier — ${dossier.businessCase.title}`,
          contentWidth * 0.63,
        );
        const headerRight = safeText(
          `Run ${dossier.identity.runId.slice(0, 8)} | ${dossier.identity.asOf}`,
        ).replace(/[\r\n]+/g, ' ');
        const headerRightWidth = doc.widthOfString(headerRight);

        doc.text(headerLeft, left, 24, { lineBreak: false });
        doc.text(headerRight, pageWidth - right - headerRightWidth, 24, { lineBreak: false });
        doc
          .moveTo(left, 38)
          .lineTo(pageWidth - right, 38)
          .lineWidth(0.5)
          .strokeColor('#E2E8F0')
          .stroke();

        // Footer (drawn at absolute coordinates within reserved bottom margin space)
        const footerY = page.height - 36;
        doc
          .moveTo(left, footerY - 6)
          .lineTo(pageWidth - right, footerY - 6)
          .lineWidth(0.5)
          .strokeColor('#E2E8F0')
          .stroke();

        const footerLeft = `Illustrative scenario output | ${rendererVersion} | ${fontBundleVersion}`;
        const footerRight = `Page ${i + 1} of ${totalPages}`;
        const footerRightWidth = doc.widthOfString(footerRight);

        doc.font(FONT_REGULAR_NAME).fontSize(7.5).fillColor('#64748B');
        doc.text(footerLeft, left, footerY, { lineBreak: false });
        doc.text(footerRight, pageWidth - right - footerRightWidth, footerY, {
          lineBreak: false,
        });
      } finally {
        page.margins.bottom = prevBottomMargin;
      }
    }
  } finally {
    doc.page = originalPage;
    doc.x = originalX;
    doc.y = originalY;
  }

  const finalPageRange = doc.bufferedPageRange();
  if (finalPageRange.count !== totalPages) {
    throw new DossierRenderError('Header/footer stamping unexpectedly altered PDF page count', {
      expectedPageCount: totalPages,
      actualPageCount: finalPageRange.count,
    });
  }
}

export class PdfKitAdapter implements PdfPort {
  readonly rendererVersion = PDFKIT_RENDERER_VERSION;
  readonly fontBundleVersion = PDF_FONT_BUNDLE_VERSION;

  async renderDossierPdf(request: PdfRenderRequest): Promise<PdfRenderResult> {
    if (!request || typeof request !== 'object') {
      throw new DossierRenderError('PDF render request is required');
    }
    const { dossier, canonicalDocumentHash, createdAtIso } = request;
    if (!dossier || dossier.schemaVersion !== DOSSIER_SCHEMA_VERSION) {
      throw new DossierRenderError('Invalid or unsupported DossierDocument for PDF rendering');
    }

    const controlledDate = parseControlledDate(createdAtIso);
    const fontPaths = loadBundledFontPaths();

    const pdfBytes = await new Promise<Uint8Array>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'LETTER',
        margins: { top: 64, bottom: 56, left: 50, right: 50 },
        bufferPages: true,
        compress: false,
        autoFirstPage: true,
        info: {
          Title: safeText(`Nimphy Dossier - ${dossier.businessCase.title}`),
          Author: 'Nimphy',
          Subject: `Run ${dossier.identity.runId}`,
          Creator: PDFKIT_RENDERER_VERSION,
          Producer: `${PDFKIT_RENDERER_NAME}@0.21.0`,
          CreationDate: controlledDate,
          ModDate: controlledDate,
        },
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
      doc.on('error', (err: Error) =>
        reject(new DossierRenderError(`PDFKit rendering failed: ${err.message}`)),
      );

      doc.registerFont(FONT_REGULAR_NAME, fontPaths.regular);
      doc.registerFont(FONT_BOLD_NAME, fontPaths.bold);
      doc.registerFont(FONT_MONO_NAME, fontPaths.mono);

      // Document Title Banner
      doc
        .font(FONT_BOLD_NAME)
        .fontSize(16)
        .fillColor('#0F172A')
        .text(safeText(dossier.businessCase.title));
      doc
        .font(FONT_REGULAR_NAME)
        .fontSize(9)
        .fillColor('#475569')
        .text(
          safeText(
            `Nimphy Illustrative Business Case Dossier | Run ${dossier.identity.runId} | Schema ${dossier.schemaVersion}`,
          ),
        );
      doc.moveDown(0.5);

      for (const sectionId of dossier.presentation.sectionOrder) {
        renderSection(doc, sectionId, dossier);
      }

      // Stamp repeated headers and footers across all buffered pages without altering page count
      stampHeadersAndFooters(doc, dossier, this.rendererVersion, this.fontBundleVersion);

      doc.end();
    });

    const pdfBytesHash = computeSha256Prefixed(pdfBytes);
    const logicalArtifactHash = computeLogicalPdfArtifactHash({
      dossierSchemaVersion: dossier.schemaVersion,
      canonicalDocumentHash,
      rendererVersion: this.rendererVersion,
      fontBundleVersion: this.fontBundleVersion,
    });

    // Count pages from buffered range or /Type /Page occurrences
    const pdfLatin1 = Buffer.from(pdfBytes).toString('latin1');
    const pageMatches = pdfLatin1.match(/\/Type\s*\/Page\b(?!s)/g);
    const pageCount = pageMatches ? pageMatches.length : 1;

    const metadata: PdfRenderMetadata = Object.freeze({
      rendererName: PDFKIT_RENDERER_NAME,
      rendererVersion: this.rendererVersion,
      fontBundleVersion: this.fontBundleVersion,
      dossierSchemaVersion: dossier.schemaVersion,
      canonicalDocumentHash,
      logicalArtifactHash,
      pdfBytesHash,
      byteLength: pdfBytes.byteLength,
      contentType: PDF_CONTENT_TYPE,
      createdAtIso: controlledDate.toISOString(),
      pageCount,
    });

    return Object.freeze({
      bytes: pdfBytes,
      metadata,
    });
  }
}
