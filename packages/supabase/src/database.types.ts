export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          created_at: string | null
          email: string | null
          id: string
          name: string
          picture_url: string | null
          primary_owner_user_id: string
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          email?: string | null
          id?: string
          name: string
          picture_url?: string | null
          primary_owner_user_id?: string
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string | null
          id?: string
          name?: string
          picture_url?: string | null
          primary_owner_user_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          alert_after_failures: number
          alerts_ready: boolean
          auto_approve_by: string | null
          auto_approve_since: string | null
          backup_late_hours: number
          id: boolean
          monitor_every_minutes: number
          test_alert_error: string | null
          test_alert_requested_at: string | null
          test_alert_sent_at: string | null
        }
        Insert: {
          alert_after_failures?: number
          alerts_ready?: boolean
          auto_approve_by?: string | null
          auto_approve_since?: string | null
          backup_late_hours?: number
          id?: boolean
          monitor_every_minutes?: number
          test_alert_error?: string | null
          test_alert_requested_at?: string | null
          test_alert_sent_at?: string | null
        }
        Update: {
          alert_after_failures?: number
          alerts_ready?: boolean
          auto_approve_by?: string | null
          auto_approve_since?: string | null
          backup_late_hours?: number
          id?: boolean
          monitor_every_minutes?: number
          test_alert_error?: string | null
          test_alert_requested_at?: string | null
          test_alert_sent_at?: string | null
        }
        Relationships: []
      }
      ask_mu_profiles: {
        Row: {
          account_id: string
          approved_by: string | null
          batch: string | null
          consented_at: string | null
          created_at: string | null
          department: Database["public"]["Enums"]["ask_mu_department"] | null
          office: string | null
          onboarded_at: string | null
          role: Database["public"]["Enums"]["ask_mu_role"]
          status: Database["public"]["Enums"]["ask_mu_profile_status"]
          student_id: string | null
          updated_at: string | null
        }
        Insert: {
          account_id: string
          approved_by?: string | null
          batch?: string | null
          consented_at?: string | null
          created_at?: string | null
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          office?: string | null
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["ask_mu_role"]
          status?: Database["public"]["Enums"]["ask_mu_profile_status"]
          student_id?: string | null
          updated_at?: string | null
        }
        Update: {
          account_id?: string
          approved_by?: string | null
          batch?: string | null
          consented_at?: string | null
          created_at?: string | null
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          office?: string | null
          onboarded_at?: string | null
          role?: Database["public"]["Enums"]["ask_mu_role"]
          status?: Database["public"]["Enums"]["ask_mu_profile_status"]
          student_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ask_mu_profiles_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: true
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor: string | null
          created_at: string
          entity: string
          entity_id: string | null
          id: number
          new_value: Json | null
          old_value: Json | null
        }
        Insert: {
          action: string
          actor?: string | null
          created_at?: string
          entity: string
          entity_id?: string | null
          id?: never
          new_value?: Json | null
          old_value?: Json | null
        }
        Update: {
          action?: string
          actor?: string | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          id?: never
          new_value?: Json | null
          old_value?: Json | null
        }
        Relationships: []
      }
      chat_event_salts: {
        Row: {
          day: string
          salt: string
        }
        Insert: {
          day: string
          salt: string
        }
        Update: {
          day?: string
          salt?: string
        }
        Relationships: []
      }
      chat_events: {
        Row: {
          asker: string
          batch: string | null
          channel: string
          content_key: string | null
          created_at: string
          department: Database["public"]["Enums"]["ask_mu_department"] | null
          id: number
          language: string | null
          ms: number
          outcome: string
          role: Database["public"]["Enums"]["ask_mu_role"] | null
          signed_in: boolean
          topic: string | null
        }
        Insert: {
          asker: string
          batch?: string | null
          channel: string
          content_key?: string | null
          created_at?: string
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          id?: never
          language?: string | null
          ms: number
          outcome: string
          role?: Database["public"]["Enums"]["ask_mu_role"] | null
          signed_in: boolean
          topic?: string | null
        }
        Update: {
          asker?: string
          batch?: string | null
          channel?: string
          content_key?: string | null
          created_at?: string
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          id?: never
          language?: string | null
          ms?: number
          outcome?: string
          role?: Database["public"]["Enums"]["ask_mu_role"] | null
          signed_in?: boolean
          topic?: string | null
        }
        Relationships: []
      }
      chat_questions: {
        Row: {
          content_key: string | null
          created_at: string
          id: number
          language: string | null
          message: string
          outcome: string
          topic: string | null
        }
        Insert: {
          content_key?: string | null
          created_at?: string
          id?: never
          language?: string | null
          message: string
          outcome: string
          topic?: string | null
        }
        Update: {
          content_key?: string | null
          created_at?: string
          id?: never
          language?: string | null
          message?: string
          outcome?: string
          topic?: string | null
        }
        Relationships: []
      }
      chat_reports: {
        Row: {
          answer: string | null
          content_key: string | null
          created_at: string
          id: string
          message: string
          note: string | null
          reason: string
          status: string
        }
        Insert: {
          answer?: string | null
          content_key?: string | null
          created_at?: string
          id?: string
          message: string
          note?: string | null
          reason: string
          status?: string
        }
        Update: {
          answer?: string | null
          content_key?: string | null
          created_at?: string
          id?: string
          message?: string
          note?: string | null
          reason?: string
          status?: string
        }
        Relationships: []
      }
      chat_unanswered: {
        Row: {
          assigned_topic: string | null
          created_at: string
          id: string
          language: string | null
          message: string
          reason: string
          status: string
          topic: string | null
        }
        Insert: {
          assigned_topic?: string | null
          created_at?: string
          id?: string
          language?: string | null
          message: string
          reason: string
          status?: string
          topic?: string | null
        }
        Update: {
          assigned_topic?: string | null
          created_at?: string
          id?: string
          language?: string | null
          message?: string
          reason?: string
          status?: string
          topic?: string | null
        }
        Relationships: []
      }
      chat_votes: {
        Row: {
          content_key: string
          created_at: string
          helpful: boolean
          id: number
        }
        Insert: {
          content_key: string
          created_at?: string
          helpful: boolean
          id?: never
        }
        Update: {
          content_key?: string
          created_at?: string
          helpful?: boolean
          id?: never
        }
        Relationships: []
      }
      content: {
        Row: {
          auto_approved: boolean
          body_bn: string | null
          body_en: string | null
          contact: string | null
          created_at: string | null
          edited_at: string | null
          embedding_bn: string | null
          embedding_en: string | null
          id: string
          key: string | null
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          knowledge_source: string | null
          last_reviewed_at: string | null
          needs_review: boolean
          office: string | null
          owner: string | null
          rejected_at: string | null
          search_text: string | null
          source_changed_at: string | null
          source_checked_at: string | null
          source_hash: string | null
          source_page: number | null
          source_url: string | null
          tags: string[]
          title_bn: string | null
          title_en: string | null
          topic: string | null
          trust: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at: string | null
        }
        Insert: {
          auto_approved?: boolean
          body_bn?: string | null
          body_en?: string | null
          contact?: string | null
          created_at?: string | null
          edited_at?: string | null
          embedding_bn?: string | null
          embedding_en?: string | null
          id?: string
          key?: string | null
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          knowledge_source?: string | null
          last_reviewed_at?: string | null
          needs_review?: boolean
          office?: string | null
          owner?: string | null
          rejected_at?: string | null
          search_text?: string | null
          source_changed_at?: string | null
          source_checked_at?: string | null
          source_hash?: string | null
          source_page?: number | null
          source_url?: string | null
          tags?: string[]
          title_bn?: string | null
          title_en?: string | null
          topic?: string | null
          trust?: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at?: string | null
        }
        Update: {
          auto_approved?: boolean
          body_bn?: string | null
          body_en?: string | null
          contact?: string | null
          created_at?: string | null
          edited_at?: string | null
          embedding_bn?: string | null
          embedding_en?: string | null
          id?: string
          key?: string | null
          kind?: Database["public"]["Enums"]["ask_mu_content_kind"]
          knowledge_source?: string | null
          last_reviewed_at?: string | null
          needs_review?: boolean
          office?: string | null
          owner?: string | null
          rejected_at?: string | null
          search_text?: string | null
          source_changed_at?: string | null
          source_checked_at?: string | null
          source_hash?: string | null
          source_page?: number | null
          source_url?: string | null
          tags?: string[]
          title_bn?: string | null
          title_en?: string | null
          topic?: string | null
          trust?: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "content_knowledge_source_fkey"
            columns: ["knowledge_source"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_sources: {
        Row: {
          added_by: string | null
          created_at: string
          file_path: string | null
          id: string
          kind: string
          name: string
          updated_at: string
          url: string | null
        }
        Insert: {
          added_by?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          kind: string
          name: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          added_by?: string | null
          created_at?: string
          file_path?: string | null
          id?: string
          kind?: string
          name?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: []
      }
      notice_sources: {
        Row: {
          collected_at: string
          external_id: string | null
          id: string
          notice_id: string
          source_id: string
          url: string | null
        }
        Insert: {
          collected_at?: string
          external_id?: string | null
          id?: string
          notice_id: string
          source_id: string
          url?: string | null
        }
        Update: {
          collected_at?: string
          external_id?: string | null
          id?: string
          notice_id?: string
          source_id?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "notice_sources_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "notices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notice_sources_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "sources"
            referencedColumns: ["id"]
          },
        ]
      }
      notices: {
        Row: {
          attachment_url: string | null
          batch: string | null
          body: string | null
          category: Database["public"]["Enums"]["ask_mu_notice_category"]
          content_hash: string | null
          created_at: string | null
          created_by: string | null
          created_by_role: Database["public"]["Enums"]["ask_mu_role"] | null
          department: Database["public"]["Enums"]["ask_mu_department"] | null
          id: string
          original_url: string | null
          published_at: string | null
          search_text: string | null
          title: string
          trust: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at: string | null
        }
        Insert: {
          attachment_url?: string | null
          batch?: string | null
          body?: string | null
          category?: Database["public"]["Enums"]["ask_mu_notice_category"]
          content_hash?: string | null
          created_at?: string | null
          created_by?: string | null
          created_by_role?: Database["public"]["Enums"]["ask_mu_role"] | null
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          id?: string
          original_url?: string | null
          published_at?: string | null
          search_text?: string | null
          title: string
          trust?: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at?: string | null
        }
        Update: {
          attachment_url?: string | null
          batch?: string | null
          body?: string | null
          category?: Database["public"]["Enums"]["ask_mu_notice_category"]
          content_hash?: string | null
          created_at?: string | null
          created_by?: string | null
          created_by_role?: Database["public"]["Enums"]["ask_mu_role"] | null
          department?: Database["public"]["Enums"]["ask_mu_department"] | null
          id?: string
          original_url?: string | null
          published_at?: string | null
          search_text?: string | null
          title?: string
          trust?: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at?: string | null
        }
        Relationships: []
      }
      source_tests: {
        Row: {
          address: string
          error: string | null
          finished_at: string | null
          id: string
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          reader: string | null
          requested_at: string
          requested_by: string
          result: Json | null
          selectors: Json | null
          started_at: string | null
          state: string | null
          used_at: string | null
        }
        Insert: {
          address: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          reader?: string | null
          requested_at?: string
          requested_by: string
          result?: Json | null
          selectors?: Json | null
          started_at?: string | null
          state?: string | null
          used_at?: string | null
        }
        Update: {
          address?: string
          error?: string | null
          finished_at?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["ask_mu_source_kind"]
          reader?: string | null
          requested_at?: string
          requested_by?: string
          result?: Json | null
          selectors?: Json | null
          started_at?: string | null
          state?: string | null
          used_at?: string | null
        }
        Relationships: []
      }
      sources: {
        Row: {
          archived_at: string | null
          archived_by: string | null
          config: Json
          created_at: string | null
          delay_seconds: number
          every_minutes: number | null
          fetch_requested_at: string | null
          id: string
          is_active: boolean
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          last_error: string | null
          last_failure_at: string | null
          last_success_at: string | null
          name: string
          pages_per_run: number
          run_started_at: string | null
          updated_at: string | null
          url: string | null
        }
        Insert: {
          archived_at?: string | null
          archived_by?: string | null
          config?: Json
          created_at?: string | null
          delay_seconds?: number
          every_minutes?: number | null
          fetch_requested_at?: string | null
          id?: string
          is_active?: boolean
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          last_error?: string | null
          last_failure_at?: string | null
          last_success_at?: string | null
          name: string
          pages_per_run?: number
          run_started_at?: string | null
          updated_at?: string | null
          url?: string | null
        }
        Update: {
          archived_at?: string | null
          archived_by?: string | null
          config?: Json
          created_at?: string | null
          delay_seconds?: number
          every_minutes?: number | null
          fetch_requested_at?: string | null
          id?: string
          is_active?: boolean
          kind?: Database["public"]["Enums"]["ask_mu_source_kind"]
          last_error?: string | null
          last_failure_at?: string | null
          last_success_at?: string | null
          name?: string
          pages_per_run?: number
          run_started_at?: string | null
          updated_at?: string | null
          url?: string | null
        }
        Relationships: []
      }
      taught_questions: {
        Row: {
          content_key: string
          created_at: string
          departments: string[]
          embedding: string
          id: string
          question: string
          report_id: string | null
          taught_by: string | null
          unanswered_id: string | null
        }
        Insert: {
          content_key: string
          created_at?: string
          departments?: string[]
          embedding: string
          id?: string
          question: string
          report_id?: string | null
          taught_by?: string | null
          unanswered_id?: string | null
        }
        Update: {
          content_key?: string
          created_at?: string
          departments?: string[]
          embedding?: string
          id?: string
          question?: string
          report_id?: string | null
          taught_by?: string | null
          unanswered_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "taught_questions_content_key_fkey"
            columns: ["content_key"]
            isOneToOne: false
            referencedRelation: "content"
            referencedColumns: ["key"]
          },
          {
            foreignKeyName: "taught_questions_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "chat_reports"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "taught_questions_taught_by_fkey"
            columns: ["taught_by"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "taught_questions_unanswered_id_fkey"
            columns: ["unanswered_id"]
            isOneToOne: false
            referencedRelation: "chat_unanswered"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      ask_mu_add_knowledge: {
        Args: {
          p_file_path?: string
          p_kind?: string
          p_name?: string
          p_parts?: Json
          p_source?: string
          p_url?: string
        }
        Returns: Json
      }
      ask_mu_add_notice: {
        Args: {
          p_attachment_url?: string
          p_batch?: string
          p_body?: string
          p_category: Database["public"]["Enums"]["ask_mu_notice_category"]
          p_channel: Database["public"]["Enums"]["ask_mu_source_kind"]
          p_department?: Database["public"]["Enums"]["ask_mu_department"]
          p_original_url?: string
          p_published_on: string
          p_title: string
        }
        Returns: string
      }
      ask_mu_add_source: {
        Args: {
          p_department: Database["public"]["Enums"]["ask_mu_department"]
          p_every_minutes: number
          p_kinds: string[]
          p_name: string
          p_test: string
          p_trust: string
        }
        Returns: string
      }
      ask_mu_admin_update_profile: {
        Args: {
          p_account_id: string
          p_office?: string
          p_role?: Database["public"]["Enums"]["ask_mu_role"]
          p_status?: Database["public"]["Enums"]["ask_mu_profile_status"]
        }
        Returns: undefined
      }
      ask_mu_admin_users: {
        Args: { p_limit?: number; p_offset?: number; p_query?: string }
        Returns: {
          account_id: string
          batch: string
          created_at: string
          department: Database["public"]["Enums"]["ask_mu_department"]
          email: string
          name: string
          office: string
          role: Database["public"]["Enums"]["ask_mu_role"]
          status: Database["public"]["Enums"]["ask_mu_profile_status"]
          student_id: string
        }[]
      }
      ask_mu_alert_state: {
        Args: never
        Returns: {
          alert_after_failures: number
          backup_late_hours: number
          monitor_every_minutes: number
          ready: boolean
          test_error: string
          test_sent_at: string
          test_state: string
          test_wait_seconds: number
        }[]
      }
      ask_mu_analytics: { Args: { p_days: number }; Returns: Json }
      ask_mu_archive_source: { Args: { p_source: string }; Returns: undefined }
      ask_mu_audit_actors: {
        Args: never
        Returns: {
          email: string
          id: string
          name: string
        }[]
      }
      ask_mu_audit_entries: {
        Args: {
          p_actor?: string
          p_area?: string
          p_before?: number
          p_from?: string
          p_limit?: number
          p_to?: string
        }
        Returns: {
          action: string
          actor_email: string
          actor_name: string
          created_at: string
          entity: string
          entity_id: string
          id: number
          new_value: Json
          old_value: Json
          total: number
        }[]
      }
      ask_mu_auto_approve_state: {
        Args: never
        Returns: {
          approved_count: number
          by_name: string
          is_on: boolean
          since: string
        }[]
      }
      ask_mu_can_post_notice: { Args: never; Returns: boolean }
      ask_mu_can_review: {
        Args: {
          p_target: Database["public"]["Tables"]["ask_mu_profiles"]["Row"]
        }
        Returns: boolean
      }
      ask_mu_can_review_content: {
        Args: { p_office: string }
        Returns: boolean
      }
      ask_mu_can_verify_notice: {
        Args: { p_department: Database["public"]["Enums"]["ask_mu_department"] }
        Returns: boolean
      }
      ask_mu_content_auto_approve: {
        Args: {
          p_row: Database["public"]["Tables"]["content"]["Row"]
          p_upload?: boolean
        }
        Returns: {
          auto_approved: boolean
          body_bn: string | null
          body_en: string | null
          contact: string | null
          created_at: string | null
          edited_at: string | null
          embedding_bn: string | null
          embedding_en: string | null
          id: string
          key: string | null
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          knowledge_source: string | null
          last_reviewed_at: string | null
          needs_review: boolean
          office: string | null
          owner: string | null
          rejected_at: string | null
          search_text: string | null
          source_changed_at: string | null
          source_checked_at: string | null
          source_hash: string | null
          source_page: number | null
          source_url: string | null
          tags: string[]
          title_bn: string | null
          title_en: string | null
          topic: string | null
          trust: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "content"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ask_mu_content_complete: {
        Args: {
          p_body_bn: string
          p_body_en: string
          p_title_bn: string
          p_title_en: string
        }
        Returns: boolean
      }
      ask_mu_content_offices: { Args: never; Returns: string[] }
      ask_mu_department_names: {
        Args: never
        Returns: {
          names: string[]
          office: string
        }[]
      }
      ask_mu_departments_in: { Args: { p_text: string }; Returns: string[] }
      ask_mu_dismiss_unanswered: { Args: { p_id: string }; Returns: undefined }
      ask_mu_edit_content: {
        Args: {
          p_body_bn: string
          p_body_en: string
          p_contact?: string
          p_key: string
          p_title_bn: string
          p_title_en: string
          p_vector_bn?: string
          p_vector_en?: string
        }
        Returns: undefined
      }
      ask_mu_is_admin: { Args: never; Returns: boolean }
      ask_mu_is_staff: { Args: never; Returns: boolean }
      ask_mu_knowledge_check: {
        Args: { p_parts: Json; p_source: string }
        Returns: undefined
      }
      ask_mu_knowledge_match: {
        Args: { p_parts: Json; p_source: string }
        Returns: {
          body: string
          key: string
          lang: string
          ord: number
          page: number
          state: string
          title: string
          vector: Json
        }[]
      }
      ask_mu_knowledge_preview: {
        Args: { p_parts?: Json; p_source?: string }
        Returns: {
          ord: number
          state: string
          title: string
        }[]
      }
      ask_mu_knowledge_sources: {
        Args: never
        Returns: {
          added_by: string
          file_path: string
          id: string
          kind: string
          languages: string[]
          name: string
          parts: number
          updated_at: string
          url: string
          waiting: number
        }[]
      }
      ask_mu_lock_content_for_review: {
        Args: { p_key: string }
        Returns: {
          auto_approved: boolean
          body_bn: string | null
          body_en: string | null
          contact: string | null
          created_at: string | null
          edited_at: string | null
          embedding_bn: string | null
          embedding_en: string | null
          id: string
          key: string | null
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          knowledge_source: string | null
          last_reviewed_at: string | null
          needs_review: boolean
          office: string | null
          owner: string | null
          rejected_at: string | null
          search_text: string | null
          source_changed_at: string | null
          source_checked_at: string | null
          source_hash: string | null
          source_page: number | null
          source_url: string | null
          tags: string[]
          title_bn: string | null
          title_en: string | null
          topic: string | null
          trust: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "content"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      ask_mu_log_chat_event: {
        Args: {
          p_account: string
          p_channel: string
          p_content_key: string
          p_language: string
          p_ms: number
          p_outcome: string
          p_sender: string
          p_topic: string
        }
        Returns: undefined
      }
      ask_mu_monitor_tick: {
        Args: { p_ready: boolean }
        Returns: {
          alert_after: number
          backup_hours: number
          every_minutes: number
          test_waiting: boolean
        }[]
      }
      ask_mu_my_role: {
        Args: never
        Returns: Database["public"]["Enums"]["ask_mu_role"]
      }
      ask_mu_name_key: { Args: { p_text: string }; Returns: string }
      ask_mu_notice_sources: {
        Args: { p_notice_id: string }
        Returns: {
          collected_at: string
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          name: string
          url: string
        }[]
      }
      ask_mu_pending_reviews: {
        Args: never
        Returns: {
          account_id: string
          batch: string
          department: Database["public"]["Enums"]["ask_mu_department"]
          duplicate_student_id: boolean
          email: string
          name: string
          onboarded_at: string
          role: Database["public"]["Enums"]["ask_mu_role"]
          student_id: string
        }[]
      }
      ask_mu_purge_chat_logs: { Args: never; Returns: number }
      ask_mu_reject_content: { Args: { p_key: string }; Returns: undefined }
      ask_mu_reject_notice: { Args: { p_id: string }; Returns: string }
      ask_mu_remove_knowledge: { Args: { p_source: string }; Returns: string }
      ask_mu_request_fetch: { Args: { p_source: string }; Returns: undefined }
      ask_mu_request_source_test: {
        Args: {
          p_address: string
          p_kind: string
          p_reader?: string
          p_selectors?: Json
        }
        Returns: string
      }
      ask_mu_request_test_alert: { Args: never; Returns: undefined }
      ask_mu_restore_source: { Args: { p_source: string }; Returns: undefined }
      ask_mu_review_content: { Args: { p_key: string }; Returns: undefined }
      ask_mu_review_profile: {
        Args: { p_account_id: string; p_approve: boolean }
        Returns: undefined
      }
      ask_mu_search_content: {
        Args: {
          p_limit?: number
          p_query?: string
          p_topic?: string
          p_vector: string
        }
        Returns: {
          auto_approved: boolean
          body_bn: string
          body_en: string
          contact: string
          key: string
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          last_reviewed_at: string
          needs_review: boolean
          office: string
          score: number
          source_file: string
          source_name: string
          source_page: number
          source_url: string
          title_bn: string
          title_en: string
          topic: string
        }[]
      }
      ask_mu_search_directory: {
        Args: { p_limit?: number; p_query: string }
        Returns: {
          auto_approved: boolean
          body_bn: string
          body_en: string
          contact: string
          key: string
          kind: Database["public"]["Enums"]["ask_mu_content_kind"]
          last_reviewed_at: string
          needs_review: boolean
          office: string
          score: number
          source_url: string
          title_bn: string
          title_en: string
          topic: string
        }[]
      }
      ask_mu_set_auto_approve: { Args: { p_on: boolean }; Returns: undefined }
      ask_mu_set_monitor: {
        Args: {
          p_alert_after: number
          p_backup_hours: number
          p_every_minutes: number
        }
        Returns: undefined
      }
      ask_mu_set_report_status: {
        Args: { p_id: string; p_status: string }
        Returns: undefined
      }
      ask_mu_source_health: {
        Args: never
        Returns: {
          archived_at: string
          archived_by: string
          behind: boolean
          channel: string
          delay_seconds: number
          department: Database["public"]["Enums"]["ask_mu_department"]
          every_minutes: number
          fetch_state: string
          fetch_wait_seconds: number
          forwarded: boolean
          id: string
          is_active: boolean
          item_count: number
          kind: Database["public"]["Enums"]["ask_mu_source_kind"]
          kinds: string[]
          last_error: string
          last_failure_at: string
          last_success_at: string
          name: string
          next_run_at: string
          page_check: boolean
          pages_per_run: number
          paused_at: string
          paused_by: string
          reader: string
          selectors: Json
          trust: string
          url: string
        }[]
      }
      ask_mu_source_is_behind: {
        Args: { p_source: Database["public"]["Tables"]["sources"]["Row"] }
        Returns: boolean
      }
      ask_mu_source_test: {
        Args: { p_test: string }
        Returns: {
          error: string
          result: Json
          state: string
          waiting: boolean
        }[]
      }
      ask_mu_sources_behind: {
        Args: never
        Returns: {
          last_success_at: string
          name: string
        }[]
      }
      ask_mu_submit_onboarding: {
        Args: {
          p_batch?: string
          p_consent?: boolean
          p_department?: Database["public"]["Enums"]["ask_mu_department"]
          p_role: Database["public"]["Enums"]["ask_mu_role"]
          p_student_id?: string
        }
        Returns: undefined
      }
      ask_mu_taught_match: {
        Args: { p_query: string; p_vector: string }
        Returns: {
          content_key: string
          question: string
          score: number
        }[]
      }
      ask_mu_teach: {
        Args: {
          p_content_key: string
          p_id: string
          p_source: string
          p_vector: string
        }
        Returns: string
      }
      ask_mu_test_alert_done: { Args: { p_error: string }; Returns: undefined }
      ask_mu_untaught: { Args: { p_id: string }; Returns: undefined }
      ask_mu_unverified_notices: {
        Args: never
        Returns: {
          attachment_url: string | null
          batch: string | null
          body: string | null
          category: Database["public"]["Enums"]["ask_mu_notice_category"]
          content_hash: string | null
          created_at: string | null
          created_by: string | null
          created_by_role: Database["public"]["Enums"]["ask_mu_role"] | null
          department: Database["public"]["Enums"]["ask_mu_department"] | null
          id: string
          original_url: string | null
          published_at: string | null
          search_text: string | null
          title: string
          trust: Database["public"]["Enums"]["ask_mu_trust"]
          updated_at: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "notices"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      ask_mu_update_source: {
        Args: {
          p_active: boolean
          p_delay_seconds: number
          p_department: Database["public"]["Enums"]["ask_mu_department"]
          p_every_minutes: number
          p_kinds: string[]
          p_name: string
          p_pages_per_run: number
          p_source: string
          p_trust: string
        }
        Returns: undefined
      }
      ask_mu_valid_selectors: { Args: { p: Json }; Returns: boolean }
      ask_mu_verify_notice: { Args: { p_id: string }; Returns: undefined }
      ask_mu_web_address: { Args: { p: string }; Returns: boolean }
    }
    Enums: {
      ask_mu_content_kind:
        | "admission"
        | "service"
        | "directory"
        | "faq"
        | "general"
      ask_mu_department:
        | "cse"
        | "eee"
        | "swe"
        | "ds"
        | "bba"
        | "eco"
        | "eng"
        | "law"
      ask_mu_notice_category:
        | "class_change"
        | "exam"
        | "result"
        | "holiday"
        | "admission"
        | "payment"
        | "event"
        | "general"
      ask_mu_profile_status: "pending" | "approved" | "rejected" | "suspended"
      ask_mu_role:
        | "student"
        | "class_rep"
        | "teacher"
        | "staff"
        | "admin"
        | "driver"
      ask_mu_source_kind:
        | "website"
        | "telegram"
        | "whatsapp"
        | "facebook"
        | "classroom"
        | "manual"
        | "other"
      ask_mu_trust: "official" | "unverified"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  storage: {
    Tables: {
      buckets: {
        Row: {
          allowed_mime_types: string[] | null
          avif_autodetection: boolean | null
          created_at: string | null
          file_size_limit: number | null
          id: string
          name: string
          owner: string | null
          owner_id: string | null
          public: boolean | null
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string | null
        }
        Insert: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id: string
          name: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
        }
        Update: {
          allowed_mime_types?: string[] | null
          avif_autodetection?: boolean | null
          created_at?: string | null
          file_size_limit?: number | null
          id?: string
          name?: string
          owner?: string | null
          owner_id?: string | null
          public?: boolean | null
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string | null
        }
        Relationships: []
      }
      buckets_analytics: {
        Row: {
          created_at: string
          deleted_at: string | null
          format: string
          id: string
          name: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          deleted_at?: string | null
          format?: string
          id?: string
          name?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      buckets_vectors: {
        Row: {
          created_at: string
          id: string
          type: Database["storage"]["Enums"]["buckettype"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          id: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          type?: Database["storage"]["Enums"]["buckettype"]
          updated_at?: string
        }
        Relationships: []
      }
      iceberg_namespaces: {
        Row: {
          bucket_name: string
          catalog_id: string
          created_at: string
          id: string
          metadata: Json
          name: string
          updated_at: string
        }
        Insert: {
          bucket_name: string
          catalog_id: string
          created_at?: string
          id?: string
          metadata?: Json
          name: string
          updated_at?: string
        }
        Update: {
          bucket_name?: string
          catalog_id?: string
          created_at?: string
          id?: string
          metadata?: Json
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "iceberg_namespaces_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "buckets_analytics"
            referencedColumns: ["id"]
          },
        ]
      }
      iceberg_tables: {
        Row: {
          bucket_name: string
          catalog_id: string
          created_at: string
          id: string
          location: string
          name: string
          namespace_id: string
          remote_table_id: string | null
          shard_id: string | null
          shard_key: string | null
          updated_at: string
        }
        Insert: {
          bucket_name: string
          catalog_id: string
          created_at?: string
          id?: string
          location: string
          name: string
          namespace_id: string
          remote_table_id?: string | null
          shard_id?: string | null
          shard_key?: string | null
          updated_at?: string
        }
        Update: {
          bucket_name?: string
          catalog_id?: string
          created_at?: string
          id?: string
          location?: string
          name?: string
          namespace_id?: string
          remote_table_id?: string | null
          shard_id?: string | null
          shard_key?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "iceberg_tables_catalog_id_fkey"
            columns: ["catalog_id"]
            isOneToOne: false
            referencedRelation: "buckets_analytics"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "iceberg_tables_namespace_id_fkey"
            columns: ["namespace_id"]
            isOneToOne: false
            referencedRelation: "iceberg_namespaces"
            referencedColumns: ["id"]
          },
        ]
      }
      migrations: {
        Row: {
          executed_at: string | null
          hash: string
          id: number
          name: string
        }
        Insert: {
          executed_at?: string | null
          hash: string
          id: number
          name: string
        }
        Update: {
          executed_at?: string | null
          hash?: string
          id?: number
          name?: string
        }
        Relationships: []
      }
      objects: {
        Row: {
          bucket_id: string | null
          created_at: string | null
          id: string
          last_accessed_at: string | null
          metadata: Json | null
          name: string | null
          owner: string | null
          owner_id: string | null
          path_tokens: string[] | null
          updated_at: string | null
          user_metadata: Json | null
          version: string | null
        }
        Insert: {
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: string[] | null
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Update: {
          bucket_id?: string | null
          created_at?: string | null
          id?: string
          last_accessed_at?: string | null
          metadata?: Json | null
          name?: string | null
          owner?: string | null
          owner_id?: string | null
          path_tokens?: string[] | null
          updated_at?: string | null
          user_metadata?: Json | null
          version?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "objects_bucketId_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads: {
        Row: {
          bucket_id: string
          created_at: string
          id: string
          in_progress_size: number
          key: string
          metadata: Json | null
          owner_id: string | null
          upload_signature: string
          user_metadata: Json | null
          version: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          id: string
          in_progress_size?: number
          key: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature: string
          user_metadata?: Json | null
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          id?: string
          in_progress_size?: number
          key?: string
          metadata?: Json | null
          owner_id?: string | null
          upload_signature?: string
          user_metadata?: Json | null
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
        ]
      }
      s3_multipart_uploads_parts: {
        Row: {
          bucket_id: string
          created_at: string
          etag: string
          id: string
          key: string
          owner_id: string | null
          part_number: number
          size: number
          upload_id: string
          version: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          etag: string
          id?: string
          key: string
          owner_id?: string | null
          part_number: number
          size?: number
          upload_id: string
          version: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          etag?: string
          id?: string
          key?: string
          owner_id?: string | null
          part_number?: number
          size?: number
          upload_id?: string
          version?: string
        }
        Relationships: [
          {
            foreignKeyName: "s3_multipart_uploads_parts_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "s3_multipart_uploads_parts_upload_id_fkey"
            columns: ["upload_id"]
            isOneToOne: false
            referencedRelation: "s3_multipart_uploads"
            referencedColumns: ["id"]
          },
        ]
      }
      vector_indexes: {
        Row: {
          bucket_id: string
          created_at: string
          data_type: string
          dimension: number
          distance_metric: string
          id: string
          metadata_configuration: Json | null
          name: string
          updated_at: string
        }
        Insert: {
          bucket_id: string
          created_at?: string
          data_type: string
          dimension: number
          distance_metric: string
          id?: string
          metadata_configuration?: Json | null
          name: string
          updated_at?: string
        }
        Update: {
          bucket_id?: string
          created_at?: string
          data_type?: string
          dimension?: number
          distance_metric?: string
          id?: string
          metadata_configuration?: Json | null
          name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vector_indexes_bucket_id_fkey"
            columns: ["bucket_id"]
            isOneToOne: false
            referencedRelation: "buckets_vectors"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      allow_any_operation: {
        Args: { expected_operations: string[] }
        Returns: boolean
      }
      allow_only_operation: {
        Args: { expected_operation: string }
        Returns: boolean
      }
      can_insert_object: {
        Args: { bucketid: string; metadata: Json; name: string; owner: string }
        Returns: undefined
      }
      extension: { Args: { name: string }; Returns: string }
      filename: { Args: { name: string }; Returns: string }
      foldername: { Args: { name: string }; Returns: string[] }
      get_common_prefix: {
        Args: { p_delimiter: string; p_key: string; p_prefix: string }
        Returns: string
      }
      get_size_by_bucket: {
        Args: never
        Returns: {
          bucket_id: string
          size: number
        }[]
      }
      list_multipart_uploads_with_delimiter: {
        Args: {
          bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_key_token?: string
          next_upload_token?: string
          prefix_param: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
        }[]
      }
      list_objects_with_delimiter: {
        Args: {
          _bucket_id: string
          delimiter_param: string
          max_keys?: number
          next_token?: string
          prefix_param: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          created_at: string
          id: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      operation: { Args: never; Returns: string }
      search: {
        Args: {
          bucketname: string
          levels?: number
          limits?: number
          offsets?: number
          prefix: string
          search?: string
          sortcolumn?: string
          sortorder?: string
        }
        Returns: {
          created_at: string
          id: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      search_by_timestamp: {
        Args: {
          p_bucket_id: string
          p_level: number
          p_limit: number
          p_prefix: string
          p_sort_column: string
          p_sort_column_after: string
          p_sort_order: string
          p_start_after: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
      search_v2: {
        Args: {
          bucket_name: string
          levels?: number
          limits?: number
          prefix: string
          sort_column?: string
          sort_column_after?: string
          sort_order?: string
          start_after?: string
        }
        Returns: {
          created_at: string
          id: string
          key: string
          last_accessed_at: string
          metadata: Json
          name: string
          updated_at: string
        }[]
      }
    }
    Enums: {
      buckettype: "STANDARD" | "ANALYTICS" | "VECTOR"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      ask_mu_content_kind: [
        "admission",
        "service",
        "directory",
        "faq",
        "general",
      ],
      ask_mu_department: [
        "cse",
        "eee",
        "swe",
        "ds",
        "bba",
        "eco",
        "eng",
        "law",
      ],
      ask_mu_notice_category: [
        "class_change",
        "exam",
        "result",
        "holiday",
        "admission",
        "payment",
        "event",
        "general",
      ],
      ask_mu_profile_status: ["pending", "approved", "rejected", "suspended"],
      ask_mu_role: [
        "student",
        "class_rep",
        "teacher",
        "staff",
        "admin",
        "driver",
      ],
      ask_mu_source_kind: [
        "website",
        "telegram",
        "whatsapp",
        "facebook",
        "classroom",
        "manual",
        "other",
      ],
      ask_mu_trust: ["official", "unverified"],
    },
  },
  storage: {
    Enums: {
      buckettype: ["STANDARD", "ANALYTICS", "VECTOR"],
    },
  },
} as const

