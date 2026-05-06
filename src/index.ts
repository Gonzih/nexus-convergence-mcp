#!/usr/bin/env node
/**
 * nexus-convergence-mcp
 *
 * MCP server wrapping the full Balanced Intelligence Convergence Pipeline.
 *
 * Tools:
 *   converge_query(query, models, policy_set)
 *     Fan out to multiple LLMs, run consensus, return structured result
 *
 *   get_evidence_ladder(query_id)
 *     Return full Evidence Ladder for a query (QUERY → CONCLUDE)
 *
 *   check_compliance(content, categories)
 *     Check content against HIPAA/EU_AI_ACT/NIST/CUSTOM policies
 *
 *   list_model_disagreements(query_id)
 *     Return where models diverged — inversions, disputed claims, low-similarity pairs
 *
 * Configure via env vars:
 *   CONVERGENCE_SERVICE_URL  (default: http://localhost:3000)
 *   CONSENSUS_SERVICE_URL    (default: http://localhost:3001)
 *   EVIDENCE_SERVICE_URL     (default: http://localhost:3002)
 *   COMPLIANCE_SERVICE_URL   (default: http://localhost:3003)
 *   NEXUS_API_KEY            (bearer token for convergence service)
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import {
  convergeQuery,
  getEvidenceLadder,
  checkCompliance,
  listModelDisagreements,
} from './lib/client.js';

const server = new Server(
  {
    name: 'nexus-convergence-mcp',
    version: '0.1.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// Tool definitions
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'converge_query',
        description:
          'Fan out a query to multiple LLMs in parallel (OpenAI, Claude, Gemini, Ollama), run multi-stage consensus validation, and return a structured result with agreement score, truth stability classification, and provenance. ' +
          'NEVER rely on one model answer. Friction between disagreements = intelligence.',
        inputSchema: {
          type: 'object' as const,
          required: ['query'],
          properties: {
            query: {
              type: 'string',
              description: 'The query to fan out to multiple models',
            },
            models: {
              type: 'array',
              items: { type: 'string' },
              description:
                'List of model names to query. E.g. ["gpt-4o", "claude-3-5-sonnet-20241022", "gemini-1.5-pro"]. Leave empty for defaults.',
              default: [],
            },
            policy_set: {
              type: 'string',
              description:
                'Optional policy set identifier for compliance filtering (e.g. "hipaa", "eu-ai-act")',
            },
          },
        },
      },
      {
        name: 'get_evidence_ladder',
        description:
          'Return the full Evidence Ladder for a query — immutable append-only audit trail showing every step: QUERY → DECOMPOSE → MODEL_EXECUTE → CONSENSUS → VERIFY → CONCLUDE. ' +
          'Each entry records: step, actor (model name or "system"), content, confidence, and timestamp.',
        inputSchema: {
          type: 'object' as const,
          required: ['query_id'],
          properties: {
            query_id: {
              type: 'string',
              description: 'The run/query ID returned by converge_query',
            },
          },
        },
      },
      {
        name: 'check_compliance',
        description:
          'Check content against compliance policy sets. Evaluates against HIPAA (PHI detection), EU_AI_ACT (prohibited use cases), NIST (PII/secrets), and CUSTOM rules. ' +
          'Returns: passed/blocked status, list of violations (BLOCK), warnings (WARN), and log entries.',
        inputSchema: {
          type: 'object' as const,
          required: ['content'],
          properties: {
            content: {
              type: 'string',
              description: 'The content to evaluate against compliance policies',
            },
            categories: {
              type: 'array',
              items: {
                type: 'string',
                enum: ['HIPAA', 'EU_AI_ACT', 'NIST', 'CUSTOM'],
              },
              description:
                'Filter to specific policy categories. Leave empty to check against all active policies.',
            },
          },
        },
      },
      {
        name: 'list_model_disagreements',
        description:
          'Return where models diverged on a query — direct contradictions (inversions), disputed claims, and low-similarity pairs with their similarity scores. ' +
          'Use this to understand the friction space: inversions are not errors, they are intelligence.',
        inputSchema: {
          type: 'object' as const,
          required: ['query_id'],
          properties: {
            query_id: {
              type: 'string',
              description: 'The run/query ID returned by converge_query',
            },
          },
        },
      },
    ],
  };
});

// Tool call handler
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    switch (name) {
      case 'converge_query': {
        const schema = z.object({
          query: z.string().min(1),
          models: z.array(z.string()).default([]),
          policy_set: z.string().optional(),
        });
        const params = schema.parse(args);
        const result = await convergeQuery(params.query, params.models, params.policy_set);

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'get_evidence_ladder': {
        const schema = z.object({ query_id: z.string() });
        const params = schema.parse(args);
        const result = await getEvidenceLadder(params.query_id);

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'check_compliance': {
        const schema = z.object({
          content: z.string().min(1),
          categories: z.array(z.string()).optional(),
        });
        const params = schema.parse(args);
        const result = await checkCompliance(params.content, params.categories);

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      case 'list_model_disagreements': {
        const schema = z.object({ query_id: z.string() });
        const params = schema.parse(args);
        const result = await listModelDisagreements(params.query_id);

        return {
          content: [
            {
              type: 'text' as const,
              text: JSON.stringify(result, null, 2),
            },
          ],
        };
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: 'text' as const, text: `Error: ${message}` }],
      isError: true,
    };
  }
});

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[nexus-convergence-mcp] running on stdio');
}

main().catch((err) => {
  console.error('[fatal]', err);
  process.exit(1);
});
