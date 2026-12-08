import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { getLocalBackendStorageDir } from "@/backend/local/paths";
import { loadReplay, replayToHtml } from "@/backend/local/run-replay";

const USAGE =
  "Usage: letta replay <conversation-id> [--format json|html] [--out <path>]";

export async function runReplaySubcommand(argv: string[]): Promise<number> {
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      options: {
        format: { type: "string", default: "html" },
        out: { type: "string" },
        help: { type: "boolean", short: "h" },
      },
      allowPositionals: true,
      strict: true,
    });

    if (values.help) {
      console.log(USAGE);
      return 0;
    }

    const [conversationId, ...extra] = positionals;
    const agentId = process.env.LETTA_AGENT_ID;
    if (!conversationId || extra.length > 0) throw new Error(USAGE);
    if (conversationId === "default" && !agentId) {
      throw new Error(
        "Conversation default requires an agent id. Set LETTA_AGENT_ID.",
      );
    }

    let output: string;
    const storageDir = getLocalBackendStorageDir();
    const replay = await loadReplay(storageDir, conversationId, agentId);

    switch (values.format) {
      case "json":
        output = `${JSON.stringify(replay, null, 2)}\n`;
        break;
      case "html":
        output = replayToHtml(replay);
        break;
      default:
        throw new Error(
          `Invalid --format "${values.format}". Use json or html.`,
        );
    }

    if (values.out) {
      writeFileSync(values.out, output);
    } else {
      await new Promise((resolve) => process.stdout.write(output, resolve));
    }

    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}
