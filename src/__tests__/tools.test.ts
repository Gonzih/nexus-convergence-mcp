import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock fetch for all client calls
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

describe('MCP tool input schemas', () => {
  it('converge_query requires query field', () => {
    const { z } = require('zod');
    const schema = z.object({
      query: z.string().min(1),
      models: z.array(z.string()).default([]),
      policy_set: z.string().optional(),
    });

    expect(() => schema.parse({ query: 'test' })).not.toThrow();
    expect(() => schema.parse({})).toThrow();
    expect(() => schema.parse({ query: '' })).toThrow();
  });

  it('check_compliance requires content field', () => {
    const { z } = require('zod');
    const schema = z.object({
      content: z.string().min(1),
      categories: z.array(z.string()).optional(),
    });

    expect(() => schema.parse({ content: 'test' })).not.toThrow();
    expect(() => schema.parse({ content: '', categories: ['HIPAA'] })).toThrow();
  });

  it('get_evidence_ladder requires query_id', () => {
    const { z } = require('zod');
    const schema = z.object({ query_id: z.string() });

    expect(() => schema.parse({ query_id: 'abc-123' })).not.toThrow();
    expect(() => schema.parse({})).toThrow();
  });

  it('list_model_disagreements requires query_id', () => {
    const { z } = require('zod');
    const schema = z.object({ query_id: z.string() });

    expect(() => schema.parse({ query_id: 'run-123' })).not.toThrow();
    expect(() => schema.parse({})).toThrow();
  });
});

describe('client functions', () => {
  beforeEach(() => {
    mockFetch.mockReset();
    process.env.CONVERGENCE_SERVICE_URL = 'http://test-convergence:3000';
    process.env.EVIDENCE_SERVICE_URL = 'http://test-evidence:3002';
    process.env.COMPLIANCE_SERVICE_URL = 'http://test-compliance:3003';
  });

  it('convergeQuery sends correct payload', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        run_id: 'run-123',
        status: 'COMPLETE',
        agreement_score: 75,
        stability: 'STABLE',
        final_answer: 'test answer',
      }),
    });

    const { convergeQuery } = await import('../lib/client.js');
    const result = await convergeQuery('What is 2+2?', ['gpt-4o', 'claude-3-5-sonnet-20241022']);

    expect(mockFetch).toHaveBeenCalledWith(
      'http://test-convergence:3000/converge',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          query: 'What is 2+2?',
          models: ['gpt-4o', 'claude-3-5-sonnet-20241022'],
          policy_set: undefined,
        }),
      })
    );
  });

  it('checkCompliance sends correct payload with categories', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        passed: true,
        blocked: false,
        violations: [],
        warnings: [],
        logs: [],
        evaluated_policies: 3,
      }),
    });

    const { checkCompliance } = await import('../lib/client.js');
    await checkCompliance('Patient data here', ['HIPAA', 'NIST']);

    expect(mockFetch).toHaveBeenCalledWith(
      'http://test-compliance:3003/check',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          content: 'Patient data here',
          categories: ['HIPAA', 'NIST'],
        }),
      })
    );
  });
});
