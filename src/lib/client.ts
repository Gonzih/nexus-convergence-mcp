/**
 * HTTP clients for the Convergence Pipeline services
 */

const CONVERGENCE_SERVICE_URL =
  process.env.CONVERGENCE_SERVICE_URL ?? 'http://localhost:3000';
const EVIDENCE_SERVICE_URL =
  process.env.EVIDENCE_SERVICE_URL ?? 'http://localhost:3002';
const COMPLIANCE_SERVICE_URL =
  process.env.COMPLIANCE_SERVICE_URL ?? 'http://localhost:3003';
const CONSENSUS_SERVICE_URL =
  process.env.CONSENSUS_SERVICE_URL ?? 'http://localhost:3001';

const NEXUS_API_KEY = process.env.NEXUS_API_KEY ?? '';

function authHeaders(): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (NEXUS_API_KEY) headers['Authorization'] = `Bearer ${NEXUS_API_KEY}`;
  return headers;
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  return response.json() as Promise<T>;
}

async function get<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: authHeaders() });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`HTTP ${response.status}: ${text}`);
  }

  return response.json() as Promise<T>;
}

export interface ConvergeResult {
  run_id: string;
  status: string;
  query: string;
  models_used: Array<{ model: string; provider: string; latency_ms: number; error?: string }>;
  successful_models: number;
  failed_models: number;
  consensus: {
    analysis_id: string;
    agreement_score: number;
    stability: string;
    agreed_claims: string[];
    disputed_claims: string[];
    inversion_count: number;
  } | null;
  final_answer: string;
  evidence_ladder_url: string;
}

export interface EvidenceLadder {
  query_id: string;
  entry_count: number;
  ladder: Array<{
    id: string;
    step: string;
    step_order: number;
    actor: string;
    content: string;
    confidence: number | null;
    created_at: string;
  }>;
}

export interface ComplianceCheckResult {
  passed: boolean;
  blocked: boolean;
  evaluated_policies: number;
  violations: Array<{ policy_name: string; category: string; severity: string; matched_snippet: string; message: string }>;
  warnings: Array<{ policy_name: string; category: string; severity: string; matched_snippet: string; message: string }>;
  logs: Array<{ policy_name: string; category: string; matched_snippet: string }>;
}

export interface ConsensusAnalysis {
  id: string;
  query_id: string;
  agreement_score: number;
  stability: string;
  agreed_claims: string[];
  disputed_claims: string[];
  inversion_pairs: Array<{ model_a: string; model_b: string; claim_a: string; claim_b: string; inversion_signal: string }>;
  similarity_matrix: Array<{ model_a: string; model_b: string; score: number }>;
}

export async function convergeQuery(
  query: string,
  models: string[],
  policySet?: string
): Promise<ConvergeResult> {
  return post<ConvergeResult>(`${CONVERGENCE_SERVICE_URL}/converge`, {
    query,
    models,
    policy_set: policySet,
  });
}

export async function getEvidenceLadder(queryId: string): Promise<EvidenceLadder> {
  return get<EvidenceLadder>(`${EVIDENCE_SERVICE_URL}/evidence/${queryId}`);
}

export async function checkCompliance(
  content: string,
  categories?: string[]
): Promise<ComplianceCheckResult> {
  return post<ComplianceCheckResult>(`${COMPLIANCE_SERVICE_URL}/check`, {
    content,
    categories,
  });
}

export async function getConsensusAnalysis(analysisId: string): Promise<ConsensusAnalysis> {
  return get<ConsensusAnalysis>(`${CONSENSUS_SERVICE_URL}/analysis/${analysisId}`);
}

export async function listModelDisagreements(queryId: string): Promise<{
  query_id: string;
  total_disagreements: number;
  inversions: ConsensusAnalysis['inversion_pairs'];
  disputed_claims: string[];
  similarity_matrix: ConsensusAnalysis['similarity_matrix'];
  low_similarity_pairs: ConsensusAnalysis['similarity_matrix'];
}> {
  // Get run from convergence service to find analysis ID
  const run = await get<{ consensus_analysis_id?: string; model_responses?: unknown[] }>(
    `${CONVERGENCE_SERVICE_URL}/runs/${queryId}`
  );

  if (!run.consensus_analysis_id) {
    return {
      query_id: queryId,
      total_disagreements: 0,
      inversions: [],
      disputed_claims: [],
      similarity_matrix: [],
      low_similarity_pairs: [],
    };
  }

  const analysis = await getConsensusAnalysis(run.consensus_analysis_id);

  const lowSimilarityPairs = analysis.similarity_matrix.filter((p) => p.score < 0.5);

  return {
    query_id: queryId,
    total_disagreements: analysis.inversion_pairs.length + analysis.disputed_claims.length,
    inversions: analysis.inversion_pairs,
    disputed_claims: analysis.disputed_claims,
    similarity_matrix: analysis.similarity_matrix,
    low_similarity_pairs: lowSimilarityPairs,
  };
}
