import { pathToFileURL } from 'node:url';
import { createVitest } from 'vitest/node';

async function loadDefaultEvalModule() {
  const vitest = await createVitest('test', {
    watch: false,
    reporters: [],
  });

  try {
    const evalModule = await vitest.vite.ssrLoadModule('/packages/ai/src/eval/index.ts');
    return {
      evalModule,
      cleanup: () => vitest.close(),
    };
  } catch (error) {
    await vitest.close();
    throw error;
  }
}

export async function runAiEvalCli(options = {}) {
  const log = options.log ?? console.log;
  const errorLog = options.errorLog ?? console.error;
  let cleanup = async () => {};

  try {
    let runMemoEvaluation = options.runMemoEvaluation;
    let formatMemoEvaluationSummary = options.formatMemoEvaluationSummary;

    if (!runMemoEvaluation || !formatMemoEvaluationSummary) {
      const loaded = await loadDefaultEvalModule();
      cleanup = loaded.cleanup;
      runMemoEvaluation = runMemoEvaluation ?? loaded.evalModule.runMemoEvaluation;
      formatMemoEvaluationSummary =
        formatMemoEvaluationSummary ?? loaded.evalModule.formatMemoEvaluationSummary;
    }

    const report = await runMemoEvaluation();
    const summary = formatMemoEvaluationSummary(report);
    log(summary);

    return report.passed ? 0 : 1;
  } catch (error) {
    errorLog('AI evaluation harness failed:', error);
    return 1;
  } finally {
    await cleanup();
  }
}

const isDirectEntrypoint =
  typeof process.argv[1] === 'string' && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectEntrypoint) {
  runAiEvalCli().then((exitCode) => {
    process.exitCode = exitCode;
  });
}
