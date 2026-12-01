export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function parseJsonResponseSafely<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawBody = await res.text();

  const looksLikeHtml =
    contentType.includes('text/html') ||
    rawBody.trimStart().toLowerCase().startsWith('<!doctype') ||
    rawBody.trimStart().toLowerCase().startsWith('<html');

  if (looksLikeHtml || !contentType.includes('application/json')) {
    const message =
      res.status === 404
        ? '백엔드 API 서버(/api/*)를 찾을 수 없습니다 (HTTP 404). GitHub Pages 같은 정적 호스팅 환경에서는 서버 API와 Gemini AI 호출을 위해 별도 백엔드 서버 연결이 필요합니다.'
        : `API 서버가 JSON 대신 HTML/비정상 응답을 반환했습니다 (HTTP ${res.status}). 백엔드 라우트 연결 상태를 확인해 주세요.`;
    throw new ApiClientError(message, res.status || 502, 'NON_JSON_RESPONSE');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    throw new ApiClientError(
      `서버 JSON 응답을 해석할 수 없습니다 (HTTP ${res.status}).`,
      res.status || 502,
      'INVALID_JSON_RESPONSE',
    );
  }

  if (!res.ok) {
    const errObj = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    const message =
      typeof errObj.error === 'string' && errObj.error.trim()
        ? errObj.error
        : `요청 처리 중 오류가 발생했습니다 (HTTP ${res.status}).`;
    const code = typeof errObj.code === 'string' && errObj.code ? errObj.code : `HTTP_${res.status}`;
    throw new ApiClientError(message, res.status, code, errObj);
  }

  return parsed as T;
}

export async function apiGetJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
  } catch {
    throw new ApiClientError(
      '네트워크 연결 오류로 API 서버에 도달할 수 없습니다.',
      0,
      'NETWORK_ERROR',
    );
  }
  return parseJsonResponseSafely<T>(res);
}

export async function apiPostJson<T>(url: string, payload: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiClientError(
      '네트워크 연결 오류로 API 서버에 도달할 수 없습니다.',
      0,
      'NETWORK_ERROR',
    );
  }
  return parseJsonResponseSafely<T>(res);
}

export interface ClassifiedApiError {
  code: string;
  categoryLabel: string;
  message: string;
  isUnconfigured: boolean;
}

export function describeApiError(err: unknown, fallbackMessage: string): ClassifiedApiError {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case 'AI_UNAVAILABLE':
        return {
          code: err.code,
          categoryLabel: 'AI 미연결 (프리뷰)',
          message: err.message,
          isUnconfigured: true,
        };
      case 'GEMINI_AUTH_ERROR':
        return {
          code: err.code,
          categoryLabel: 'Gemini 인증 오류',
          message: err.message,
          isUnconfigured: false,
        };
      case 'GEMINI_QUOTA_EXCEEDED':
        return {
          code: err.code,
          categoryLabel: '호출 한도 초과',
          message: err.message,
          isUnconfigured: false,
        };
      case 'GEMINI_TEMPORARILY_UNAVAILABLE':
        return {
          code: err.code,
          categoryLabel: '일시적 서버 혼잡',
          message: err.message,
          isUnconfigured: false,
        };
      case 'GEMINI_MODEL_NOT_FOUND':
      case 'GEMINI_BAD_REQUEST':
      case 'GEMINI_EMPTY_RESPONSE':
      case 'GEMINI_UPSTREAM_ERROR':
        return {
          code: err.code,
          categoryLabel: 'Gemini 서버 오류',
          message: err.message,
          isUnconfigured: false,
        };
      case 'NON_JSON_RESPONSE':
      case 'INVALID_JSON_RESPONSE':
        return {
          code: err.code,
          categoryLabel: '백엔드 API 미연결 / 응답 오류',
          message: err.message,
          isUnconfigured: false,
        };
      case 'NETWORK_ERROR':
        return {
          code: err.code,
          categoryLabel: '네트워크 오류',
          message: err.message,
          isUnconfigured: false,
        };
      default:
        return {
          code: err.code,
          categoryLabel: 'API 요청 오류',
          message: err.message,
          isUnconfigured: false,
        };
    }
  }

  return {
    code: 'UNKNOWN_ERROR',
    categoryLabel: '요청 오류',
    message: err instanceof Error && err.message ? err.message : fallbackMessage,
    isUnconfigured: false,
  };
}

