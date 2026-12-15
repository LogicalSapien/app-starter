import { config } from "@/config/config";
import { supabase } from "@/lib/supabase";
import type { ApiResponse } from "@/types";

class ApiClient {
  private baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  private async getAuthHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };

    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session?.access_token) {
      headers["Authorization"] = `Bearer ${session.access_token}`;
    }

    return headers;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
  ): Promise<ApiResponse<T>> {
    const headers = await this.getAuthHeaders();
    const url = `${this.baseUrl}${path}`;

    const init: RequestInit = {
      method,
      headers,
    };

    if (body && method !== "GET") {
      init.body = JSON.stringify(body);
    }

    const response = await fetch(url, init);

    if (!response.ok) {
      const errorBody = await response.json().catch(() => null);
      const message =
        errorBody?.message ||
        errorBody?.error ||
        `Request failed with status ${response.status}`;
      throw new ApiError(message, response.status, errorBody);
    }

    const data = await response.json();
    return data as ApiResponse<T>;
  }

  async get<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>("GET", path);
  }

  async post<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>("POST", path, body);
  }

  async put<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>("PUT", path, body);
  }

  async patch<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
    return this.request<T>("PATCH", path, body);
  }

  async delete<T>(path: string): Promise<ApiResponse<T>> {
    return this.request<T>("DELETE", path);
  }
}

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export const api = new ApiClient(config.apiUrl);

// ── Prompt Templates API ────────────────────────────────────────────────────

const PT = "/api/v1/prompt-templates";

export const promptTemplatesApi = {
  list: (params?: { name?: string; label?: string; isActive?: string }) => {
    const q = new URLSearchParams(params as Record<string, string>).toString();
    return api.get(`${PT}${q ? `?${q}` : ""}`);
  },
  names: () => api.get(`${PT}/names`),
  analytics: () => api.get(`${PT}/analytics`),
  versions: (name: string) => api.get(`${PT}/versions/${name}`),
  getById: (id: string) => api.get(`${PT}/${id}`),
  create: (data: Record<string, unknown>) => api.post(PT, data),
  update: (id: string, data: Record<string, unknown>) =>
    api.put(`${PT}/${id}`, data),
  promote: (id: string, archiveOthers = true) =>
    api.post(`${PT}/${id}/promote`, { archiveOthers }),
  clone: (id: string) => api.post(`${PT}/${id}/clone`),
  remove: (id: string) => api.delete(`${PT}/${id}`),
  diff: (fromId: string, toId: string) =>
    api.get(`${PT}/${fromId}/diff?compareTo=${toId}`),
  rollback: (name: string) => api.post(`${PT}/rollback/${name}`),
  submitReview: (id: string) => api.post(`${PT}/${id}/submit-review`),
  approve: (id: string, notes?: string) =>
    api.post(`${PT}/${id}/approve`, { notes }),
  reject: (id: string, notes: string) =>
    api.post(`${PT}/${id}/reject`, { notes }),
  abResults: (name: string) => api.get(`${PT}/ab-results/${name}`),
};
