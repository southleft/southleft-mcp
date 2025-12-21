/**
 * WordPress REST API Client
 *
 * Handles authenticated API calls to WordPress sites.
 */

import type {
  WPPostTypesResponse,
  WPBlocksResponse,
  WPACFResponse,
  WPPost,
  WPPostsSearchParams,
  WPError,
} from './types.js';

export interface WordPressCredentials {
  siteUrl: string;
  username: string;
  appPassword: string;
}

export class WordPressClient {
  private readonly baseUrl: string;
  private readonly authHeader: string;

  constructor(credentials: WordPressCredentials) {
    // Normalize URL - remove trailing slash
    this.baseUrl = credentials.siteUrl.replace(/\/+$/, '');

    // Create Basic Auth header
    const encoded = btoa(`${credentials.username}:${credentials.appPassword}`);
    this.authHeader = `Basic ${encoded}`;
  }

  /**
   * Make an authenticated GET request
   */
  private async get<T>(endpoint: string): Promise<T> {
    const url = `${this.baseUrl}/wp-json${endpoint}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': this.authHeader,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const error = await this.parseError(response);
      throw new Error(`WordPress API error: ${error.message} (${error.code})`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Parse error response from WordPress
   */
  private async parseError(response: Response): Promise<WPError> {
    try {
      const data = await response.json() as { code?: string; message?: string };
      return {
        code: data.code || 'unknown_error',
        message: data.message || response.statusText,
        data: { status: response.status },
      };
    } catch {
      return {
        code: 'parse_error',
        message: response.statusText || 'Unknown error',
        data: { status: response.status },
      };
    }
  }

  /**
   * Get all post types with their schemas
   */
  async getPostTypes(): Promise<WPPostTypesResponse> {
    return this.get<WPPostTypesResponse>('/southleft/v1/schema/post-types');
  }

  /**
   * Get all Gutenberg blocks
   */
  async getBlocks(): Promise<WPBlocksResponse> {
    return this.get<WPBlocksResponse>('/southleft/v1/schema/blocks');
  }

  /**
   * Get ACF schema for a specific post type
   */
  async getACFSchema(postType: string): Promise<WPACFResponse> {
    return this.get<WPACFResponse>(`/southleft/v1/schema/acf/${encodeURIComponent(postType)}`);
  }

  /**
   * Get templates
   */
  async getTemplates(): Promise<{ templates: unknown[]; message?: string }> {
    return this.get('/southleft/v1/schema/templates');
  }

  /**
   * Get a single post by ID
   */
  async getPost(postType: string, id: number): Promise<WPPost> {
    const restBase = postType === 'post' ? 'posts' : postType === 'page' ? 'pages' : postType;
    return this.get<WPPost>(`/wp/v2/${restBase}/${id}?context=edit`);
  }

  /**
   * Get a post by slug
   */
  async getPostBySlug(postType: string, slug: string): Promise<WPPost | null> {
    const restBase = postType === 'post' ? 'posts' : postType === 'page' ? 'pages' : postType;
    const posts = await this.get<WPPost[]>(`/wp/v2/${restBase}?slug=${encodeURIComponent(slug)}&context=edit`);
    return posts.length > 0 ? posts[0] : null;
  }

  /**
   * Search posts with filters
   */
  async searchPosts(params: WPPostsSearchParams): Promise<{ posts: WPPost[]; total: number; totalPages: number }> {
    const postType = params.post_type || 'post';
    const restBase = postType === 'post' ? 'posts' : postType === 'page' ? 'pages' : postType;

    // Build query string
    const queryParams = new URLSearchParams();
    queryParams.set('context', 'edit');

    if (params.search) {
      queryParams.set('search', params.search);
    }
    if (params.status) {
      queryParams.set('status', params.status);
    }
    if (params.per_page) {
      queryParams.set('per_page', Math.min(params.per_page, 100).toString());
    }
    if (params.page) {
      queryParams.set('page', params.page.toString());
    }
    if (params.orderby) {
      queryParams.set('orderby', params.orderby);
    }
    if (params.order) {
      queryParams.set('order', params.order);
    }

    const url = `${this.baseUrl}/wp-json/wp/v2/${restBase}?${queryParams.toString()}`;

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': this.authHeader,
        'Accept': 'application/json',
      },
    });

    if (!response.ok) {
      const error = await this.parseError(response);
      throw new Error(`WordPress API error: ${error.message} (${error.code})`);
    }

    const posts = await response.json() as WPPost[];
    const total = parseInt(response.headers.get('X-WP-Total') || '0', 10);
    const totalPages = parseInt(response.headers.get('X-WP-TotalPages') || '0', 10);

    return { posts, total, totalPages };
  }

  /**
   * Test connection to WordPress site
   */
  async testConnection(): Promise<{ success: boolean; user?: string; error?: string }> {
    try {
      const user = await this.get<{ name: string }>('/wp/v2/users/me');
      return { success: true, user: user.name };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }
}
