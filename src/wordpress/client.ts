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
  WPPostCreateParams,
  WPPostUpdateParams,
  WPMedia,
  WPMediaUploadParams,
  WPMediaUpdateParams,
  WPTerm,
  WPTermCreateParams,
  WPTaxonomy,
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
   * Get the WordPress site URL
   */
  getSiteUrl(): string {
    return this.baseUrl;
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
   * Make an authenticated POST request with JSON body
   */
  private async post<T>(endpoint: string, data: Record<string, unknown>): Promise<T> {
    const url = `${this.baseUrl}/wp-json${endpoint}`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await this.parseError(response);
      throw new Error(`WordPress API error: ${error.message} (${error.code})`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Make an authenticated PUT request with JSON body
   */
  private async put<T>(endpoint: string, data: Record<string, unknown>): Promise<T> {
    const url = `${this.baseUrl}/wp-json${endpoint}`;

    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        'Authorization': this.authHeader,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify(data),
    });

    if (!response.ok) {
      const error = await this.parseError(response);
      throw new Error(`WordPress API error: ${error.message} (${error.code})`);
    }

    return response.json() as Promise<T>;
  }

  /**
   * Make an authenticated DELETE request
   */
  private async delete<T>(endpoint: string, force = false): Promise<T> {
    const url = `${this.baseUrl}/wp-json${endpoint}${force ? '?force=true' : ''}`;

    const response = await fetch(url, {
      method: 'DELETE',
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
   * Upload a file via POST with multipart/form-data
   */
  private async uploadFile<T>(endpoint: string, file: ArrayBuffer | Blob, filename: string, mimeType: string, additionalData?: Record<string, string>): Promise<T> {
    const url = `${this.baseUrl}/wp-json${endpoint}`;

    // Create FormData for file upload
    const formData = new FormData();
    const blob = file instanceof Blob ? file : new Blob([file], { type: mimeType });
    formData.append('file', blob, filename);

    // Add additional fields if provided
    if (additionalData) {
      for (const [key, value] of Object.entries(additionalData)) {
        formData.append(key, value);
      }
    }

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'Authorization': this.authHeader,
        // Don't set Content-Type - browser will set it with boundary for multipart
      },
      body: formData,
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
   * Analyze content patterns for a post type
   */
  async getContentPatterns(
    postType: string,
    limit: number = 20
  ): Promise<{
    post_type: string;
    posts_analyzed: number;
    posts_with_blocks: number;
    total_blocks: number;
    unique_blocks: number;
    block_usage: Array<{
      block_name: string;
      count: number;
      percentage: number;
      position_bias: string;
      positions: { first: number; middle: number; last: number };
    }>;
    patterns: {
      common_pairs: Record<string, number>;
      opening_sequences: Record<string, number>;
      closing_sequences: Record<string, number>;
    };
    recommendations: {
      intro_block?: string;
      closing_block?: string;
      most_used_blocks?: string[];
      block_preference?: string;
      acf_usage_percentage?: number;
    };
  }> {
    return this.get(`/southleft/v1/schema/patterns/${encodeURIComponent(postType)}?limit=${limit}`);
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

  // ============================================
  // POST WRITE METHODS
  // ============================================

  /**
   * Get the REST base for a post type
   */
  private getRestBase(postType: string): string {
    if (postType === 'post') return 'posts';
    if (postType === 'page') return 'pages';
    return postType;
  }

  /**
   * Create a new post
   */
  async createPost(postType: string, params: WPPostCreateParams): Promise<WPPost> {
    const restBase = this.getRestBase(postType);
    return this.post<WPPost>(`/wp/v2/${restBase}`, params as Record<string, unknown>);
  }

  /**
   * Update an existing post
   */
  async updatePost(postType: string, params: WPPostUpdateParams): Promise<WPPost> {
    const restBase = this.getRestBase(postType);
    const { id, ...data } = params;
    return this.put<WPPost>(`/wp/v2/${restBase}/${id}`, data as Record<string, unknown>);
  }

  /**
   * Delete a post (moves to trash by default, force=true to permanently delete)
   */
  async deletePost(postType: string, id: number, force = false): Promise<{ deleted: boolean; previous: WPPost }> {
    const restBase = this.getRestBase(postType);
    return this.delete<{ deleted: boolean; previous: WPPost }>(`/wp/v2/${restBase}/${id}`, force);
  }

  /**
   * Set post status (convenience method for common status changes)
   */
  async setPostStatus(postType: string, id: number, status: 'draft' | 'publish' | 'pending' | 'private' | 'trash'): Promise<WPPost> {
    const restBase = this.getRestBase(postType);
    return this.put<WPPost>(`/wp/v2/${restBase}/${id}`, { status });
  }

  /**
   * Update ACF fields for a post using the custom endpoint
   * This bypasses the show_in_rest limitation of ACF field groups
   */
  async updateACFFields(postId: number, fields: Record<string, unknown>): Promise<{
    success: boolean;
    post_id: number;
    updated: Record<string, unknown>;
    errors?: Record<string, string>;
    acf_data: Record<string, unknown>;
  }> {
    return this.post<{
      success: boolean;
      post_id: number;
      updated: Record<string, unknown>;
      errors?: Record<string, string>;
      acf_data: Record<string, unknown>;
    }>(`/southleft/v1/acf/update/${postId}`, fields);
  }

  // ============================================
  // TAXONOMY METHODS
  // ============================================

  /**
   * Get all taxonomies for a post type
   */
  async getTaxonomies(postType?: string): Promise<WPTaxonomy[]> {
    const endpoint = postType
      ? `/wp/v2/taxonomies?type=${encodeURIComponent(postType)}`
      : '/wp/v2/taxonomies';
    const response = await this.get<Record<string, WPTaxonomy>>(endpoint);
    return Object.values(response);
  }

  /**
   * Get terms for a taxonomy
   */
  async getTerms(taxonomy: string, params?: { search?: string; per_page?: number; page?: number; parent?: number; hide_empty?: boolean }): Promise<{ terms: WPTerm[]; total: number; totalPages: number }> {
    const queryParams = new URLSearchParams();

    if (params?.search) queryParams.set('search', params.search);
    if (params?.per_page) queryParams.set('per_page', Math.min(params.per_page, 100).toString());
    if (params?.page) queryParams.set('page', params.page.toString());
    if (params?.parent !== undefined) queryParams.set('parent', params.parent.toString());
    if (params?.hide_empty !== undefined) queryParams.set('hide_empty', params.hide_empty.toString());

    const queryString = queryParams.toString();
    const url = `${this.baseUrl}/wp-json/wp/v2/${taxonomy}${queryString ? `?${queryString}` : ''}`;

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

    const terms = await response.json() as WPTerm[];
    const total = parseInt(response.headers.get('X-WP-Total') || '0', 10);
    const totalPages = parseInt(response.headers.get('X-WP-TotalPages') || '0', 10);

    return { terms, total, totalPages };
  }

  /**
   * Create a new term
   */
  async createTerm(taxonomy: string, params: WPTermCreateParams): Promise<WPTerm> {
    return this.post<WPTerm>(`/wp/v2/${taxonomy}`, params as Record<string, unknown>);
  }

  /**
   * Update an existing term
   */
  async updateTerm(taxonomy: string, id: number, params: Partial<WPTermCreateParams>): Promise<WPTerm> {
    return this.put<WPTerm>(`/wp/v2/${taxonomy}/${id}`, params as Record<string, unknown>);
  }

  /**
   * Delete a term
   */
  async deleteTerm(taxonomy: string, id: number, force = true): Promise<{ deleted: boolean }> {
    return this.delete<{ deleted: boolean }>(`/wp/v2/${taxonomy}/${id}`, force);
  }

  /**
   * Set terms on a post (replaces existing terms for that taxonomy)
   */
  async setPostTerms(postType: string, postId: number, taxonomy: string, termIds: number[]): Promise<WPPost> {
    const restBase = this.getRestBase(postType);
    // The field name is the taxonomy rest_base (e.g., 'categories', 'tags', or custom taxonomy slug)
    return this.put<WPPost>(`/wp/v2/${restBase}/${postId}`, { [taxonomy]: termIds });
  }

  // ============================================
  // MEDIA METHODS
  // ============================================

  /**
   * Upload a media file
   */
  async uploadMedia(params: WPMediaUploadParams): Promise<WPMedia> {
    const additionalData: Record<string, string> = {};
    if (params.title) additionalData['title'] = params.title;
    if (params.alt_text) additionalData['alt_text'] = params.alt_text;
    if (params.caption) additionalData['caption'] = params.caption;
    if (params.description) additionalData['description'] = params.description;

    return this.uploadFile<WPMedia>(
      '/wp/v2/media',
      params.file,
      params.filename,
      params.mime_type,
      Object.keys(additionalData).length > 0 ? additionalData : undefined
    );
  }

  /**
   * Get a media item by ID
   */
  async getMedia(id: number): Promise<WPMedia> {
    return this.get<WPMedia>(`/wp/v2/media/${id}`);
  }

  /**
   * Update media metadata
   */
  async updateMedia(params: WPMediaUpdateParams): Promise<WPMedia> {
    const { id, ...data } = params;
    return this.put<WPMedia>(`/wp/v2/media/${id}`, data as Record<string, unknown>);
  }

  /**
   * Attach media to a post (set the post parent)
   */
  async attachMedia(mediaId: number, postId: number): Promise<WPMedia> {
    return this.put<WPMedia>(`/wp/v2/media/${mediaId}`, { post: postId });
  }

  /**
   * Set featured image on a post
   */
  async setFeaturedImage(postType: string, postId: number, mediaId: number): Promise<WPPost> {
    const restBase = this.getRestBase(postType);
    return this.put<WPPost>(`/wp/v2/${restBase}/${postId}`, { featured_media: mediaId });
  }

  /**
   * Delete a media item
   */
  async deleteMedia(id: number, force = true): Promise<{ deleted: boolean; previous: WPMedia }> {
    return this.delete<{ deleted: boolean; previous: WPMedia }>(`/wp/v2/media/${id}`, force);
  }

  /**
   * Search media
   */
  async searchMedia(params?: { search?: string; per_page?: number; page?: number; media_type?: string; mime_type?: string }): Promise<{ media: WPMedia[]; total: number; totalPages: number }> {
    const queryParams = new URLSearchParams();

    if (params?.search) queryParams.set('search', params.search);
    if (params?.per_page) queryParams.set('per_page', Math.min(params.per_page, 100).toString());
    if (params?.page) queryParams.set('page', params.page.toString());
    if (params?.media_type) queryParams.set('media_type', params.media_type);
    if (params?.mime_type) queryParams.set('mime_type', params.mime_type);

    const queryString = queryParams.toString();
    const url = `${this.baseUrl}/wp-json/wp/v2/media${queryString ? `?${queryString}` : ''}`;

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

    const media = await response.json() as WPMedia[];
    const total = parseInt(response.headers.get('X-WP-Total') || '0', 10);
    const totalPages = parseInt(response.headers.get('X-WP-TotalPages') || '0', 10);

    return { media, total, totalPages };
  }
}
