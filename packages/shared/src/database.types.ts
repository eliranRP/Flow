
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "accounts": {
                  Row: {
                    "archived_at": string | null,"category_id": string | null,"company_id": string,"created_at": string,"description": string | null,"excluded_from_pnl": boolean,"id": string,"is_bank": boolean,"is_system": boolean,"loan_part": Database["public"]['Enums']["loan_split_part"] | null,"name": string,"type": string
                  }
                  Insert: {
                    "archived_at"?: string | null,"category_id"?: string | null,"company_id": string,"created_at"?: string,"description"?: string | null,"excluded_from_pnl"?: boolean,"id"?: string,"is_bank"?: boolean,"is_system"?: boolean,"loan_part"?: Database["public"]['Enums']["loan_split_part"] | null,"name": string,"type": string
                  }
                  Update: {
                    "archived_at"?: string | null,"category_id"?: string | null,"company_id"?: string,"created_at"?: string,"description"?: string | null,"excluded_from_pnl"?: boolean,"id"?: string,"is_bank"?: boolean,"is_system"?: boolean,"loan_part"?: Database["public"]['Enums']["loan_split_part"] | null,"name"?: string,"type"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "accounts_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "accounts_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"active_companies": {
                  Row: {
                    "company_id": string,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "company_id": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "active_companies_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"allocations": {
                  Row: {
                    "amount_net": number,"company_id": string,"created_at": string,"id": string,"project_id": string,"share_bp": number,"transaction_id": string,"updated_at": string
                  }
                  Insert: {
                    "amount_net": number,"company_id": string,"created_at"?: string,"id"?: string,"project_id": string,"share_bp": number,"transaction_id": string,"updated_at"?: string
                  }
                  Update: {
                    "amount_net"?: number,"company_id"?: string,"created_at"?: string,"id"?: string,"project_id"?: string,"share_bp"?: number,"transaction_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "allocations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "allocations_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "allocations_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_kind": string,"chain_seq": number | null,"company_id": string,"created_at": string,"entity": string,"entity_id": string | null,"id": number,"meta": NonNullable<Json>,"new_values": Json | null,"old_values": Json | null,"prev_hash": string | null,"row_hash": string | null,"sealed_at": string | null,"source": string | null
                  }
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_kind"?: string,"chain_seq"?: number | null,"company_id": string,"created_at"?: string,"entity": string,"entity_id"?: string | null,"id"?: never,"meta"?: NonNullable<Json>,"new_values"?: Json | null,"old_values"?: Json | null,"prev_hash"?: string | null,"row_hash"?: string | null,"sealed_at"?: string | null,"source"?: string | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_kind"?: string,"chain_seq"?: number | null,"company_id"?: string,"created_at"?: string,"entity"?: string,"entity_id"?: string | null,"id"?: never,"meta"?: NonNullable<Json>,"new_values"?: Json | null,"old_values"?: Json | null,"prev_hash"?: string | null,"row_hash"?: string | null,"sealed_at"?: string | null,"source"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"bank_reconciliation_lines": {
                  Row: {
                    "amount_minor": number,"cash_date": string,"company_id": string,"reconciliation_id": string,"transaction_id": string
                  }
                  Insert: {
                    "amount_minor": number,"cash_date": string,"company_id": string,"reconciliation_id": string,"transaction_id": string
                  }
                  Update: {
                    "amount_minor"?: number,"cash_date"?: string,"company_id"?: string,"reconciliation_id"?: string,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_reconciliation_lines_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bank_reconciliation_lines_line_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: true
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "bank_reconciliation_lines_rec_fkey"
      columns: ["company_id","reconciliation_id"]
isOneToOne: false
      referencedRelation: "bank_reconciliations"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"bank_reconciliation_transfers": {
                  Row: {
                    "amount_minor": number,"cash_date": string,"company_id": string,"leg_id": string,"reconciliation_id": string
                  }
                  Insert: {
                    "amount_minor": number,"cash_date": string,"company_id": string,"leg_id": string,"reconciliation_id": string
                  }
                  Update: {
                    "amount_minor"?: number,"cash_date"?: string,"company_id"?: string,"leg_id"?: string,"reconciliation_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_reconciliation_transfers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bank_reconciliation_transfers_leg_fkey"
      columns: ["company_id","leg_id"]
isOneToOne: true
      referencedRelation: "bank_transfer_legs"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "bank_reconciliation_transfers_rec_fkey"
      columns: ["company_id","reconciliation_id"]
isOneToOne: false
      referencedRelation: "bank_reconciliations"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"bank_reconciliations": {
                  Row: {
                    "bank_account_id": string,"company_id": string,"created_at": string,"created_by": string | null,"currency": string,"ending_balance_minor": number,"finished_at": string | null,"finished_by": string | null,"id": string,"opening_balance_minor": number,"statement_date": string,"status": string
                  }
                  Insert: {
                    "bank_account_id": string,"company_id": string,"created_at"?: string,"created_by"?: string | null,"currency": string,"ending_balance_minor": number,"finished_at"?: string | null,"finished_by"?: string | null,"id"?: string,"opening_balance_minor": number,"statement_date": string,"status"?: string
                  }
                  Update: {
                    "bank_account_id"?: string,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"ending_balance_minor"?: number,"finished_at"?: string | null,"finished_by"?: string | null,"id"?: string,"opening_balance_minor"?: number,"statement_date"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_reconciliations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_transfer_legs": {
                  Row: {
                    "amount_minor": number,"bank_account_id": string,"cash_date": string,"company_id": string,"currency": string,"external_id": string,"id": string,"provider": Database["public"]['Enums']["connector_provider"],"reason": string,"removed_at": string | null,"updated_at": string
                  }
                  Insert: {
                    "amount_minor": number,"bank_account_id": string,"cash_date": string,"company_id": string,"currency": string,"external_id": string,"id"?: string,"provider": Database["public"]['Enums']["connector_provider"],"reason": string,"removed_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number,"bank_account_id"?: string,"cash_date"?: string,"company_id"?: string,"currency"?: string,"external_id"?: string,"id"?: string,"provider"?: Database["public"]['Enums']["connector_provider"],"reason"?: string,"removed_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_transfer_legs_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"categories": {
                  Row: {
                    "company_id": string,"created_at": string,"excluded_from_pnl": boolean,"group_name": string | null,"hidden": boolean,"id": string,"in_cash": boolean,"is_default": boolean,"kind": Database["public"]['Enums']["category_kind"],"ledger_account_id": string | null,"loan_part": Database["public"]['Enums']["loan_split_part"] | null,"name": string,"parent_id": string | null,"rehab": boolean | null,"sort_order": number,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"excluded_from_pnl"?: boolean,"group_name"?: string | null,"hidden"?: boolean,"id"?: string,"in_cash"?: boolean,"is_default"?: boolean,"kind": Database["public"]['Enums']["category_kind"],"ledger_account_id"?: string | null,"loan_part"?: Database["public"]['Enums']["loan_split_part"] | null,"name": string,"parent_id"?: string | null,"rehab"?: boolean | null,"sort_order": number,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"excluded_from_pnl"?: boolean,"group_name"?: string | null,"hidden"?: boolean,"id"?: string,"in_cash"?: boolean,"is_default"?: boolean,"kind"?: Database["public"]['Enums']["category_kind"],"ledger_account_id"?: string | null,"loan_part"?: Database["public"]['Enums']["loan_split_part"] | null,"name"?: string,"parent_id"?: string | null,"rehab"?: boolean | null,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "categories_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "categories_company_id_ledger_account_id_fkey"
      columns: ["company_id","ledger_account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "categories_parent_fkey"
      columns: ["company_id","parent_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"companies": {
                  Row: {
                    "after_overhead": boolean,"base_currency": string,"books_closed_through": string | null,"cash_basis": string,"created_at": string,"id": string,"is_demo": boolean,"land_account_id": string | null,"last_sumit_company_id": number | null,"name": string,"overhead_project_id": string | null,"owner_id": string,"tax_bracket_bp": number | null,"tax_id": string | null,"updated_at": string,"vat_rate_bp": number,"vat_registered": boolean
                  }
                  Insert: {
                    "after_overhead"?: boolean,"base_currency"?: string,"books_closed_through"?: string | null,"cash_basis"?: string,"created_at"?: string,"id"?: string,"is_demo"?: boolean,"land_account_id"?: string | null,"last_sumit_company_id"?: number | null,"name": string,"overhead_project_id"?: string | null,"owner_id"?: string,"tax_bracket_bp"?: number | null,"tax_id"?: string | null,"updated_at"?: string,"vat_rate_bp"?: number,"vat_registered"?: boolean
                  }
                  Update: {
                    "after_overhead"?: boolean,"base_currency"?: string,"books_closed_through"?: string | null,"cash_basis"?: string,"created_at"?: string,"id"?: string,"is_demo"?: boolean,"land_account_id"?: string | null,"last_sumit_company_id"?: number | null,"name"?: string,"overhead_project_id"?: string | null,"owner_id"?: string,"tax_bracket_bp"?: number | null,"tax_id"?: string | null,"updated_at"?: string,"vat_rate_bp"?: number,"vat_registered"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "companies_land_account_fkey"
      columns: ["id","land_account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "companies_overhead_project_fk"
      columns: ["id","overhead_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"company_integrations": {
                  Row: {
                    "company_id": string,"created_at": string,"daily_call_cap": number,"enabled": boolean,"mode": string,"provider": string,"threshold": number,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"daily_call_cap"?: number,"enabled"?: boolean,"mode"?: string,"provider": string,"threshold"?: number,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"daily_call_cap"?: number,"enabled"?: boolean,"mode"?: string,"provider"?: string,"threshold"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_integrations_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_invites": {
                  Row: {
                    "company_id": string,"created_at": string,"decided_at": string | null,"decided_by": string | null,"email": string,"email_releases": number,"email_sends": number,"emailed_at": string | null,"expires_at": string,"id": string,"invited_by": string | null,"role": string,"seen_at": string | null,"status": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"email": string,"email_releases"?: number,"email_sends"?: number,"emailed_at"?: string | null,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"role": string,"seen_at"?: string | null,"status"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"decided_at"?: string | null,"decided_by"?: string | null,"email"?: string,"email_releases"?: number,"email_sends"?: number,"emailed_at"?: string | null,"expires_at"?: string,"id"?: string,"invited_by"?: string | null,"role"?: string,"seen_at"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_invites_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_members": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"invited_by": string | null,"role": string,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"invited_by"?: string | null,"role": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"invited_by"?: string | null,"role"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_members_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"company_viewers": {
                  Row: {
                    "company_id": string,"created_at": string,"user_id": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "company_viewers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"connector_connections": {
                  Row: {
                    "account_from": NonNullable<Json>,"account_labels": NonNullable<Json>,"accounts_chosen_at": string | null,"card_labels": NonNullable<Json>,"company_id": string,"created_at": string,"dek_ciphertext": string,"dek_nonce": string,"envelope_version": string,"id": string,"import_from": string | null,"kek_ref": string,"kek_version": string,"key_ciphertext": string,"key_nonce": string,"last_error": string | null,"last_sync_at": string | null,"next_attempt_at": string | null,"org_label": string | null,"provider": Database["public"]['Enums']["connector_provider"],"reject_attempts": number,"settings": NonNullable<Json>,"skip_account_ids": (string)[],"slot": number,"sync_account_ids": (string)[] | null,"sync_claimed_at": string | null,"sync_cursor": string | null,"updated_at": string
                  }
                  Insert: {
                    "account_from"?: NonNullable<Json>,"account_labels"?: NonNullable<Json>,"accounts_chosen_at"?: string | null,"card_labels"?: NonNullable<Json>,"company_id": string,"created_at"?: string,"dek_ciphertext": string,"dek_nonce": string,"envelope_version": string,"id"?: string,"import_from"?: string | null,"kek_ref": string,"kek_version": string,"key_ciphertext": string,"key_nonce": string,"last_error"?: string | null,"last_sync_at"?: string | null,"next_attempt_at"?: string | null,"org_label"?: string | null,"provider": Database["public"]['Enums']["connector_provider"],"reject_attempts"?: number,"settings"?: NonNullable<Json>,"skip_account_ids"?: (string)[],"slot"?: number,"sync_account_ids"?: (string)[] | null,"sync_claimed_at"?: string | null,"sync_cursor"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "account_from"?: NonNullable<Json>,"account_labels"?: NonNullable<Json>,"accounts_chosen_at"?: string | null,"card_labels"?: NonNullable<Json>,"company_id"?: string,"created_at"?: string,"dek_ciphertext"?: string,"dek_nonce"?: string,"envelope_version"?: string,"id"?: string,"import_from"?: string | null,"kek_ref"?: string,"kek_version"?: string,"key_ciphertext"?: string,"key_nonce"?: string,"last_error"?: string | null,"last_sync_at"?: string | null,"next_attempt_at"?: string | null,"org_label"?: string | null,"provider"?: Database["public"]['Enums']["connector_provider"],"reject_attempts"?: number,"settings"?: NonNullable<Json>,"skip_account_ids"?: (string)[],"slot"?: number,"sync_account_ids"?: (string)[] | null,"sync_claimed_at"?: string | null,"sync_cursor"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connector_connections_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"connector_refresh_requests": {
                  Row: {
                    "claimed_at": string | null,"company_id": string,"forced": boolean,"id": number,"provider": Database["public"]['Enums']["connector_provider"],"requested_at": string
                  }
                  Insert: {
                    "claimed_at"?: string | null,"company_id": string,"forced"?: boolean,"id"?: never,"provider": Database["public"]['Enums']["connector_provider"],"requested_at"?: string
                  }
                  Update: {
                    "claimed_at"?: string | null,"company_id"?: string,"forced"?: boolean,"id"?: never,"provider"?: Database["public"]['Enums']["connector_provider"],"requested_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "connector_refresh_requests_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"connector_skips": {
                  Row: {
                    "company_id": string,"external_id": string | null,"id": number,"provider": Database["public"]['Enums']["connector_provider"],"reason": string,"skipped_at": string,"slot": number
                  }
                  Insert: {
                    "company_id": string,"external_id"?: string | null,"id"?: never,"provider": Database["public"]['Enums']["connector_provider"],"reason": string,"skipped_at"?: string,"slot"?: number
                  }
                  Update: {
                    "company_id"?: string,"external_id"?: string | null,"id"?: never,"provider"?: Database["public"]['Enums']["connector_provider"],"reason"?: string,"skipped_at"?: string,"slot"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "connector_skips_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"customers": {
                  Row: {
                    "company_id": string,"company_number": string | null,"created_at": string,"id": string,"name": string,"sumit_external_id": number | null,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"company_number"?: string | null,"created_at"?: string,"id"?: string,"name": string,"sumit_external_id"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"company_number"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"sumit_external_id"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"depreciation_rows": {
                  Row: {
                    "amount_minor": number,"asset_id": string,"company_id": string,"due_date": string,"entry_id": string | null,"id": string,"kind": string,"period": string,"seq": number
                  }
                  Insert: {
                    "amount_minor": number,"asset_id": string,"company_id": string,"due_date": string,"entry_id"?: string | null,"id"?: string,"kind"?: string,"period": string,"seq": number
                  }
                  Update: {
                    "amount_minor"?: number,"asset_id"?: string,"company_id"?: string,"due_date"?: string,"entry_id"?: string | null,"id"?: string,"kind"?: string,"period"?: string,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "depreciation_rows_asset_fkey"
      columns: ["company_id","asset_id"]
isOneToOne: false
      referencedRelation: "fixed_assets"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "depreciation_rows_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "depreciation_rows_entry_fkey"
      columns: ["company_id","entry_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"fixed_assets": {
                  Row: {
                    "accum_account_id": string,"asset_class": string,"company_id": string,"cost_basis_minor": number,"created_at": string,"created_by": string | null,"currency": string,"description": string | null,"disposal_kind": string | null,"disposal_proceeds_minor": number | null,"disposed_on": string | null,"expense_category_id": string,"id": string,"land_minor": number,"name": string,"placed_in_service": string,"prior_depreciation_minor": number,"prior_through": string | null,"project_id": string | null,"recovery_years": number,"salvage_minor": number
                  }
                  Insert: {
                    "accum_account_id": string,"asset_class": string,"company_id": string,"cost_basis_minor": number,"created_at"?: string,"created_by"?: string | null,"currency": string,"description"?: string | null,"disposal_kind"?: string | null,"disposal_proceeds_minor"?: number | null,"disposed_on"?: string | null,"expense_category_id": string,"id"?: string,"land_minor"?: number,"name": string,"placed_in_service": string,"prior_depreciation_minor"?: number,"prior_through"?: string | null,"project_id"?: string | null,"recovery_years": number,"salvage_minor"?: number
                  }
                  Update: {
                    "accum_account_id"?: string,"asset_class"?: string,"company_id"?: string,"cost_basis_minor"?: number,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"description"?: string | null,"disposal_kind"?: string | null,"disposal_proceeds_minor"?: number | null,"disposed_on"?: string | null,"expense_category_id"?: string,"id"?: string,"land_minor"?: number,"name"?: string,"placed_in_service"?: string,"prior_depreciation_minor"?: number,"prior_through"?: string | null,"project_id"?: string | null,"recovery_years"?: number,"salvage_minor"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "fixed_assets_account_fkey"
      columns: ["company_id","accum_account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "fixed_assets_category_fkey"
      columns: ["company_id","expense_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "fixed_assets_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fixed_assets_project_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"forecast_line_matches": {
                  Row: {
                    "company_id": string,"edit_id": string,"expected_minor": number,"id": string,"matched_at": string,"month": string,"transaction_id": string
                  }
                  Insert: {
                    "company_id": string,"edit_id": string,"expected_minor": number,"id"?: string,"matched_at"?: string,"month": string,"transaction_id": string
                  }
                  Update: {
                    "company_id"?: string,"edit_id"?: string,"expected_minor"?: number,"id"?: string,"matched_at"?: string,"month"?: string,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "forecast_line_matches_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "forecast_line_matches_edit_id_fkey"
      columns: ["edit_id"]
isOneToOne: false
      referencedRelation: "project_forecast_edits"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "forecast_line_matches_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: true
      referencedRelation: "transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"forecast_overrides": {
                  Row: {
                    "amount_minor": number | null,"company_id": string,"created_at": string,"due_on": string | null,"id": string,"item_key": string,"month": string,"moved_out": boolean,"updated_at": string
                  }
                  Insert: {
                    "amount_minor"?: number | null,"company_id": string,"created_at"?: string,"due_on"?: string | null,"id"?: string,"item_key": string,"month": string,"moved_out"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "amount_minor"?: number | null,"company_id"?: string,"created_at"?: string,"due_on"?: string | null,"id"?: string,"item_key"?: string,"month"?: string,"moved_out"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "forecast_overrides_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"invoice_match_dismissals": {
                  Row: {
                    "bank_transaction_id": string,"company_id": string,"dismissed_at": string,"dismissed_by": string | null,"transaction_id": string
                  }
                  Insert: {
                    "bank_transaction_id": string,"company_id": string,"dismissed_at"?: string,"dismissed_by"?: string | null,"transaction_id": string
                  }
                  Update: {
                    "bank_transaction_id"?: string,"company_id"?: string,"dismissed_at"?: string,"dismissed_by"?: string | null,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_match_dismissals_company_id_bank_transaction_id_fkey"
      columns: ["company_id","bank_transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoice_match_dismissals_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_match_dismissals_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"invoice_paid_marks": {
                  Row: {
                    "company_id": string,"marked_at": string,"marked_by": string | null,"transaction_id": string
                  }
                  Insert: {
                    "company_id": string,"marked_at"?: string,"marked_by"?: string | null,"transaction_id": string
                  }
                  Update: {
                    "company_id"?: string,"marked_at"?: string,"marked_by"?: string | null,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_paid_marks_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_paid_marks_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"invoice_payment_links": {
                  Row: {
                    "bank_transaction_id": string,"company_id": string,"linked_at": string,"linked_by": string | null,"transaction_id": string
                  }
                  Insert: {
                    "bank_transaction_id": string,"company_id": string,"linked_at"?: string,"linked_by"?: string | null,"transaction_id": string
                  }
                  Update: {
                    "bank_transaction_id"?: string,"company_id"?: string,"linked_at"?: string,"linked_by"?: string | null,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "invoice_payment_links_company_id_bank_transaction_id_fkey"
      columns: ["company_id","bank_transaction_id"]
isOneToOne: true
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "invoice_payment_links_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "invoice_payment_links_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"jev_line_failures": {
                  Row: {
                    "attempts": number,"company_id": string,"model_version": string,"refused_at": string | null,"refused_inputs": string | null,"retry_after": string,"transaction_id": string,"updated_at": string
                  }
                  Insert: {
                    "attempts"?: number,"company_id": string,"model_version": string,"refused_at"?: string | null,"refused_inputs"?: string | null,"retry_after": string,"transaction_id": string,"updated_at"?: string
                  }
                  Update: {
                    "attempts"?: number,"company_id"?: string,"model_version"?: string,"refused_at"?: string | null,"refused_inputs"?: string | null,"retry_after"?: string,"transaction_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "jev_line_failures_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"jev_outcomes": {
                  Row: {
                    "category_match": boolean | null,"company_id": string,"confidence": number,"final_category_id": string | null,"final_project_id": string | null,"model_version": string,"project_match": boolean | null,"resolved_at": string,"review_status": Database["public"]['Enums']["review_status"],"suggested_category_id": string | null,"suggested_project_id": string | null,"suggestion_id": string,"transaction_id": string
                  }
                  Insert: {
                    "category_match"?: boolean | null,"company_id": string,"confidence": number,"final_category_id"?: string | null,"final_project_id"?: string | null,"model_version": string,"project_match"?: boolean | null,"resolved_at"?: string,"review_status": Database["public"]['Enums']["review_status"],"suggested_category_id"?: string | null,"suggested_project_id"?: string | null,"suggestion_id": string,"transaction_id": string
                  }
                  Update: {
                    "category_match"?: boolean | null,"company_id"?: string,"confidence"?: number,"final_category_id"?: string | null,"final_project_id"?: string | null,"model_version"?: string,"project_match"?: boolean | null,"resolved_at"?: string,"review_status"?: Database["public"]['Enums']["review_status"],"suggested_category_id"?: string | null,"suggested_project_id"?: string | null,"suggestion_id"?: string,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "jev_outcomes_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "jev_outcomes_suggestion_id_fkey"
      columns: ["suggestion_id"]
isOneToOne: false
      referencedRelation: "tag_suggestions"
      referencedColumns: ["id"]
    }
                  ]
                },"jev_prefills": {
                  Row: {
                    "category_id": string | null,"company_id": string,"confidence": number | null,"created_at": string,"id": string,"loan_id": string | null,"loan_parts": Json | null,"model_version": string | null,"prior_allocations": NonNullable<Json>,"prior_category_id": string | null,"prior_category_suggested": boolean,"prior_project_id": string | null,"project_id": string | null,"transaction_id": string,"undone_at": string | null,"undone_by": string | null
                  }
                  Insert: {
                    "category_id"?: string | null,"company_id": string,"confidence"?: number | null,"created_at"?: string,"id"?: string,"loan_id"?: string | null,"loan_parts"?: Json | null,"model_version"?: string | null,"prior_allocations"?: NonNullable<Json>,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean,"prior_project_id"?: string | null,"project_id"?: string | null,"transaction_id": string,"undone_at"?: string | null,"undone_by"?: string | null
                  }
                  Update: {
                    "category_id"?: string | null,"company_id"?: string,"confidence"?: number | null,"created_at"?: string,"id"?: string,"loan_id"?: string | null,"loan_parts"?: Json | null,"model_version"?: string | null,"prior_allocations"?: NonNullable<Json>,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean,"prior_project_id"?: string | null,"project_id"?: string | null,"transaction_id"?: string,"undone_at"?: string | null,"undone_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "jev_prefills_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"jev_usage": {
                  Row: {
                    "calls": number,"company_id": string,"failed": number,"finished_at": string | null,"id": string,"input_tokens": number,"output_tokens": number,"reserved": number,"run_id": string,"started_at": string,"tagged": number,"usage_day": string
                  }
                  Insert: {
                    "calls"?: number,"company_id": string,"failed"?: number,"finished_at"?: string | null,"id"?: string,"input_tokens"?: number,"output_tokens"?: number,"reserved": number,"run_id": string,"started_at"?: string,"tagged"?: number,"usage_day"?: string
                  }
                  Update: {
                    "calls"?: number,"company_id"?: string,"failed"?: number,"finished_at"?: string | null,"id"?: string,"input_tokens"?: number,"output_tokens"?: number,"reserved"?: number,"run_id"?: string,"started_at"?: string,"tagged"?: number,"usage_day"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "jev_usage_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"journal_counter_legs": {
                  Row: {
                    "account_id": string,"amount_minor": number,"company_id": string,"id": string,"ordinal": number,"project_id": string | null,"transaction_id": string
                  }
                  Insert: {
                    "account_id": string,"amount_minor": number,"company_id": string,"id"?: string,"ordinal": number,"project_id"?: string | null,"transaction_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount_minor"?: number,"company_id"?: string,"id"?: string,"ordinal"?: number,"project_id"?: string | null,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_counter_legs_account_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "journal_counter_legs_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_counter_legs_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_counter_legs_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["transaction_id"]
    }
                  ]
                },"journal_entries": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"reason": string | null,"reference": string | null,"reverses_id": string | null,"transaction_id": string,"updated_at": string | null,"updated_by": string | null,"version": number
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"reason"?: string | null,"reference"?: string | null,"reverses_id"?: string | null,"transaction_id": string,"updated_at"?: string | null,"updated_by"?: string | null,"version"?: number
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"reason"?: string | null,"reference"?: string | null,"reverses_id"?: string | null,"transaction_id"?: string,"updated_at"?: string | null,"updated_by"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_entries_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_entries_line_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"journal_entry_versions": {
                  Row: {
                    "company_id": string,"currency": string,"description": string,"doc_date": string,"id": string,"legs": NonNullable<Json>,"pnl_minor": number,"reason": string | null,"reference": string | null,"replaced_at": string,"replaced_by": string | null,"replaced_reason": string,"transaction_id": string,"version": number,"written_at": string,"written_by": string | null
                  }
                  Insert: {
                    "company_id": string,"currency": string,"description": string,"doc_date": string,"id"?: string,"legs": NonNullable<Json>,"pnl_minor": number,"reason"?: string | null,"reference"?: string | null,"replaced_at"?: string,"replaced_by"?: string | null,"replaced_reason": string,"transaction_id": string,"version": number,"written_at": string,"written_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"currency"?: string,"description"?: string,"doc_date"?: string,"id"?: string,"legs"?: NonNullable<Json>,"pnl_minor"?: number,"reason"?: string | null,"reference"?: string | null,"replaced_at"?: string,"replaced_by"?: string | null,"replaced_reason"?: string,"transaction_id"?: string,"version"?: number,"written_at"?: string,"written_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "journal_entry_versions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "journal_entry_versions_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "journal_entries"
      referencedColumns: ["transaction_id"]
    }
                  ]
                },"legs": {
                  Row: {
                    "account_id": string,"amount_minor": number,"category_id": string | null,"company_id": string,"created_at": string,"draft": boolean,"gross_up": boolean,"id": string,"leg_kind": string,"loan_id": string | null,"loan_split_fallback": boolean,"needs_review": boolean,"ordinal": number,"part": Database["public"]['Enums']["loan_split_part"] | null,"part_memo": string | null,"part_ordinal": number | null,"part_percent": number | null,"part_rest": boolean,"project_explicit": boolean,"project_id": string | null,"scheduled_minor": number | null,"split_part": boolean,"transaction_id": string
                  }
                  Insert: {
                    "account_id": string,"amount_minor": number,"category_id"?: string | null,"company_id": string,"created_at"?: string,"draft"?: boolean,"gross_up"?: boolean,"id"?: string,"leg_kind": string,"loan_id"?: string | null,"loan_split_fallback"?: boolean,"needs_review"?: boolean,"ordinal": number,"part"?: Database["public"]['Enums']["loan_split_part"] | null,"part_memo"?: string | null,"part_ordinal"?: number | null,"part_percent"?: number | null,"part_rest"?: boolean,"project_explicit"?: boolean,"project_id"?: string | null,"scheduled_minor"?: number | null,"split_part"?: boolean,"transaction_id": string
                  }
                  Update: {
                    "account_id"?: string,"amount_minor"?: number,"category_id"?: string | null,"company_id"?: string,"created_at"?: string,"draft"?: boolean,"gross_up"?: boolean,"id"?: string,"leg_kind"?: string,"loan_id"?: string | null,"loan_split_fallback"?: boolean,"needs_review"?: boolean,"ordinal"?: number,"part"?: Database["public"]['Enums']["loan_split_part"] | null,"part_memo"?: string | null,"part_ordinal"?: number | null,"part_percent"?: number | null,"part_rest"?: boolean,"project_explicit"?: boolean,"project_id"?: string | null,"scheduled_minor"?: number | null,"split_part"?: boolean,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "legs_company_id_account_id_fkey"
      columns: ["company_id","account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "legs_company_id_category_id_fkey"
      columns: ["company_id","category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "legs_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "legs_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "legs_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "legs_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "legs_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "legs_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"loan_category_switches": {
                  Row: {
                    "category_id": string,"company_id": string,"created_at": string,"effective_date": string,"id": string,"loan_id": string,"part": Database["public"]['Enums']["loan_split_part"],"updated_at": string
                  }
                  Insert: {
                    "category_id": string,"company_id": string,"created_at"?: string,"effective_date": string,"id"?: string,"loan_id": string,"part": Database["public"]['Enums']["loan_split_part"],"updated_at"?: string
                  }
                  Update: {
                    "category_id"?: string,"company_id"?: string,"created_at"?: string,"effective_date"?: string,"id"?: string,"loan_id"?: string,"part"?: Database["public"]['Enums']["loan_split_part"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_category_switches_category_fkey"
      columns: ["company_id","category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loan_category_switches_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_category_switches_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_category_switches_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_category_switches_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loan_payment_changes": {
                  Row: {
                    "company_id": string,"created_at": string,"effective_date": string,"escrow_minor": number,"id": string,"loan_id": string,"note": string | null,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"effective_date": string,"escrow_minor": number,"id"?: string,"loan_id": string,"note"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"effective_date"?: string,"escrow_minor"?: number,"id"?: string,"loan_id"?: string,"note"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_payment_changes_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_payment_changes_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_payment_changes_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_payment_changes_loan_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loan_rates": {
                  Row: {
                    "annual_rate_ppm": number,"company_id": string,"created_at": string,"effective_date": string,"id": string,"loan_id": string,"updated_at": string
                  }
                  Insert: {
                    "annual_rate_ppm": number,"company_id": string,"created_at"?: string,"effective_date": string,"id"?: string,"loan_id": string,"updated_at"?: string
                  }
                  Update: {
                    "annual_rate_ppm"?: number,"company_id"?: string,"created_at"?: string,"effective_date"?: string,"id"?: string,"loan_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_rates_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loan_rates_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_rates_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_rates_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loan_schedule_meta": {
                  Row: {
                    "balloon_minor": number | null,"balloon_ratio": number | null,"built_at": string,"company_id": string,"error": string | null,"final_adjustment_minor": number | null,"loan_id": string,"state": string,"terms_hash": string
                  }
                  Insert: {
                    "balloon_minor"?: number | null,"balloon_ratio"?: number | null,"built_at"?: string,"company_id": string,"error"?: string | null,"final_adjustment_minor"?: number | null,"loan_id": string,"state": string,"terms_hash": string
                  }
                  Update: {
                    "balloon_minor"?: number | null,"balloon_ratio"?: number | null,"built_at"?: string,"company_id"?: string,"error"?: string | null,"final_adjustment_minor"?: number | null,"loan_id"?: string,"state"?: string,"terms_hash"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_schedule_meta_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_schedule_meta_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_schedule_meta_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loan_schedule_rows": {
                  Row: {
                    "balance_minor": number,"company_id": string,"due_date": string,"escrow_minor": number,"interest_minor": number,"loan_id": string,"payment_minor": number,"period": number,"principal_minor": number
                  }
                  Insert: {
                    "balance_minor": number,"company_id": string,"due_date": string,"escrow_minor": number,"interest_minor": number,"loan_id": string,"payment_minor": number,"period": number,"principal_minor": number
                  }
                  Update: {
                    "balance_minor"?: number,"company_id"?: string,"due_date"?: string,"escrow_minor"?: number,"interest_minor"?: number,"loan_id"?: string,"payment_minor"?: number,"period"?: number,"principal_minor"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "loan_schedule_rows_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_schedule_rows_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loan_schedule_rows_company_id_loan_id_fkey"
      columns: ["company_id","loan_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loans": {
                  Row: {
                    "amortization_months": number | null,"annual_rate_ppm": number,"closed_on": string | null,"closing_paid_minor": number | null,"company_id": string,"created_at": string,"currency": string,"escrow_category_id": string | null,"escrow_minor": number,"fees_category_id": string | null,"id": string,"interest_category_id": string | null,"interest_only_months": number | null,"kind": Database["public"]['Enums']["loan_kind"],"name": string,"payment_minor": number | null,"principal_category_id": string | null,"principal_minor": number,"project_id": string | null,"rate_index": string | null,"rate_margin_ppm": number | null,"refinanced_into_id": string | null,"sort_order": number | null,"start_date": string,"status": Database["public"]['Enums']["loan_status"],"term_months": number | null,"updated_at": string
                  }
                  Insert: {
                    "amortization_months"?: number | null,"annual_rate_ppm": number,"closed_on"?: string | null,"closing_paid_minor"?: number | null,"company_id": string,"created_at"?: string,"currency": string,"escrow_category_id"?: string | null,"escrow_minor": number,"fees_category_id"?: string | null,"id"?: string,"interest_category_id"?: string | null,"interest_only_months"?: number | null,"kind"?: Database["public"]['Enums']["loan_kind"],"name": string,"payment_minor"?: number | null,"principal_category_id"?: string | null,"principal_minor": number,"project_id"?: string | null,"rate_index"?: string | null,"rate_margin_ppm"?: number | null,"refinanced_into_id"?: string | null,"sort_order"?: number | null,"start_date": string,"status"?: Database["public"]['Enums']["loan_status"],"term_months"?: number | null,"updated_at"?: string
                  }
                  Update: {
                    "amortization_months"?: number | null,"annual_rate_ppm"?: number,"closed_on"?: string | null,"closing_paid_minor"?: number | null,"company_id"?: string,"created_at"?: string,"currency"?: string,"escrow_category_id"?: string | null,"escrow_minor"?: number,"fees_category_id"?: string | null,"id"?: string,"interest_category_id"?: string | null,"interest_only_months"?: number | null,"kind"?: Database["public"]['Enums']["loan_kind"],"name"?: string,"payment_minor"?: number | null,"principal_category_id"?: string | null,"principal_minor"?: number,"project_id"?: string | null,"rate_index"?: string | null,"rate_margin_ppm"?: number | null,"refinanced_into_id"?: string | null,"sort_order"?: number | null,"start_date"?: string,"status"?: Database["public"]['Enums']["loan_status"],"term_months"?: number | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "loans_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loans_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loans_escrow_category_fkey"
      columns: ["company_id","escrow_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loans_fees_category_fkey"
      columns: ["company_id","fees_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loans_interest_category_fkey"
      columns: ["company_id","interest_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loans_principal_category_fkey"
      columns: ["company_id","principal_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "loans_refinanced_into_fkey"
      columns: ["company_id","refinanced_into_id"]
isOneToOne: false
      referencedRelation: "loan_balances"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loans_refinanced_into_fkey"
      columns: ["company_id","refinanced_into_id"]
isOneToOne: false
      referencedRelation: "loan_unsplit_payments"
      referencedColumns: ["company_id","loan_id"]
    },{
      foreignKeyName: "loans_refinanced_into_fkey"
      columns: ["company_id","refinanced_into_id"]
isOneToOne: false
      referencedRelation: "loans"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"member_reports": {
                  Row: {
                    "company_id": string,"config": NonNullable<Json>,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"config": NonNullable<Json>,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"config"?: NonNullable<Json>,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "member_reports_company_id_fkey"
      columns: ["company_id"]
isOneToOne: true
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"notification_prefs": {
                  Row: {
                    "evening_reminder": boolean,"evening_sent_on": string | null,"new_line_mark": string | null,"new_released_mark": string | null,"new_releases": number,"new_transaction": boolean,"prompt_answered_at": string | null,"updated_at": string,"user_id": string,"weekly_released_on": string | null,"weekly_sent_on": string | null,"weekly_summary": boolean
                  }
                  Insert: {
                    "evening_reminder"?: boolean,"evening_sent_on"?: string | null,"new_line_mark"?: string | null,"new_released_mark"?: string | null,"new_releases"?: number,"new_transaction"?: boolean,"prompt_answered_at"?: string | null,"updated_at"?: string,"user_id": string,"weekly_released_on"?: string | null,"weekly_sent_on"?: string | null,"weekly_summary"?: boolean
                  }
                  Update: {
                    "evening_reminder"?: boolean,"evening_sent_on"?: string | null,"new_line_mark"?: string | null,"new_released_mark"?: string | null,"new_releases"?: number,"new_transaction"?: boolean,"prompt_answered_at"?: string | null,"updated_at"?: string,"user_id"?: string,"weekly_released_on"?: string | null,"weekly_sent_on"?: string | null,"weekly_summary"?: boolean
                  }
                  Relationships: [
                    
                  ]
                },"overhead": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"transaction_id": string,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"transaction_id": string,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"transaction_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "overhead_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "overhead_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"party_external_refs": {
                  Row: {
                    "company_id": string,"customer_id": string | null,"external_id": string,"kind": string,"provider": Database["public"]['Enums']["connector_provider"],"supplier_id": string | null
                  }
                  Insert: {
                    "company_id": string,"customer_id"?: string | null,"external_id": string,"kind": string,"provider": Database["public"]['Enums']["connector_provider"],"supplier_id"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"customer_id"?: string | null,"external_id"?: string,"kind"?: string,"provider"?: Database["public"]['Enums']["connector_provider"],"supplier_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "party_external_refs_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "party_external_refs_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "party_external_refs_company_id_supplier_id_fkey"
      columns: ["company_id","supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"prepaid_refunds": {
                  Row: {
                    "amount_minor": number,"company_id": string,"created_at": string,"id": string,"prior": NonNullable<Json>,"schedule_id": string,"transaction_id": string
                  }
                  Insert: {
                    "amount_minor": number,"company_id": string,"created_at"?: string,"id"?: string,"prior": NonNullable<Json>,"schedule_id": string,"transaction_id": string
                  }
                  Update: {
                    "amount_minor"?: number,"company_id"?: string,"created_at"?: string,"id"?: string,"prior"?: NonNullable<Json>,"schedule_id"?: string,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prepaid_refunds_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prepaid_refunds_line_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: true
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_refunds_schedule_fkey"
      columns: ["company_id","schedule_id"]
isOneToOne: false
      referencedRelation: "prepaid_schedules"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"prepaid_rows": {
                  Row: {
                    "amount_minor": number,"company_id": string,"due_date": string,"entry_id": string | null,"id": string,"kind": string,"schedule_id": string,"seq": number
                  }
                  Insert: {
                    "amount_minor": number,"company_id": string,"due_date": string,"entry_id"?: string | null,"id"?: string,"kind"?: string,"schedule_id": string,"seq": number
                  }
                  Update: {
                    "amount_minor"?: number,"company_id"?: string,"due_date"?: string,"entry_id"?: string | null,"id"?: string,"kind"?: string,"schedule_id"?: string,"seq"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "prepaid_rows_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prepaid_rows_entry_fkey"
      columns: ["company_id","entry_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_rows_schedule_fkey"
      columns: ["company_id","schedule_id"]
isOneToOne: false
      referencedRelation: "prepaid_schedules"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"prepaid_schedules": {
                  Row: {
                    "company_id": string,"created_at": string,"created_by": string | null,"currency": string,"day_of_month": number,"description": string,"end_mode": string | null,"ended_by": string | null,"ended_on": string | null,"expense_category_id": string,"id": string,"months": number,"prepaid_account_id": string,"prepaid_category_id": string,"prior": NonNullable<Json>,"project_id": string | null,"start_month": string,"status": string,"total_minor": number,"transaction_id": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"created_by"?: string | null,"currency": string,"day_of_month": number,"description": string,"end_mode"?: string | null,"ended_by"?: string | null,"ended_on"?: string | null,"expense_category_id": string,"id"?: string,"months": number,"prepaid_account_id": string,"prepaid_category_id": string,"prior": NonNullable<Json>,"project_id"?: string | null,"start_month": string,"status"?: string,"total_minor": number,"transaction_id": string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"day_of_month"?: number,"description"?: string,"end_mode"?: string | null,"ended_by"?: string | null,"ended_on"?: string | null,"expense_category_id"?: string,"id"?: string,"months"?: number,"prepaid_account_id"?: string,"prepaid_category_id"?: string,"prior"?: NonNullable<Json>,"project_id"?: string | null,"start_month"?: string,"status"?: string,"total_minor"?: number,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "prepaid_schedules_account_fkey"
      columns: ["company_id","prepaid_account_id"]
isOneToOne: false
      referencedRelation: "accounts"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_schedules_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "prepaid_schedules_expense_category_fkey"
      columns: ["company_id","expense_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_schedules_line_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: true
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_schedules_prepaid_category_fkey"
      columns: ["company_id","prepaid_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "prepaid_schedules_project_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"project_forecast_edits": {
                  Row: {
                    "amount_minor": number | null,"category_id": string | null,"company_id": string,"created_at": string,"created_by": string | null,"direction": string | null,"id": string,"kind": string,"pace": string,"project_id": string,"row_key": string | null,"start_month": string
                  }
                  Insert: {
                    "amount_minor"?: number | null,"category_id"?: string | null,"company_id": string,"created_at"?: string,"created_by"?: string | null,"direction"?: string | null,"id"?: string,"kind": string,"pace"?: string,"project_id": string,"row_key"?: string | null,"start_month": string
                  }
                  Update: {
                    "amount_minor"?: number | null,"category_id"?: string | null,"company_id"?: string,"created_at"?: string,"created_by"?: string | null,"direction"?: string | null,"id"?: string,"kind"?: string,"pace"?: string,"project_id"?: string,"row_key"?: string | null,"start_month"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_forecast_edits_category_id_fkey"
      columns: ["category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_forecast_edits_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_forecast_edits_project_id_fkey"
      columns: ["project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["id"]
    }
                  ]
                },"project_groups": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"name": string,"sort_order": number,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"name": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"name"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_groups_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"project_values": {
                  Row: {
                    "company_id": string,"created_at": string,"project_id": string,"value_date": string,"value_minor": number
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"project_id": string,"value_date": string,"value_minor": number
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"project_id"?: string,"value_date"?: string,"value_minor"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "project_values_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "project_values_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"projects": {
                  Row: {
                    "after_overhead": boolean | null,"arv_minor": number | null,"budget_agorot": number | null,"company_id": string,"created_at": string,"finished_on": string | null,"group_id": string | null,"id": string,"investment_currency": string,"land_minor": number | null,"name": string,"not_relevant": (string)[] | null,"purchase_minor": number | null,"selling_cost_bp": number | null,"state_label": string | null,"status": Database["public"]['Enums']["project_status"],"sumit_budget_section_id": number | null,"units": number | null,"updated_at": string,"value_date": string | null,"value_minor": number | null
                  }
                  Insert: {
                    "after_overhead"?: boolean | null,"arv_minor"?: number | null,"budget_agorot"?: number | null,"company_id": string,"created_at"?: string,"finished_on"?: string | null,"group_id"?: string | null,"id"?: string,"investment_currency"?: string,"land_minor"?: number | null,"name": string,"not_relevant"?: (string)[] | null,"purchase_minor"?: number | null,"selling_cost_bp"?: number | null,"state_label"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"sumit_budget_section_id"?: number | null,"units"?: number | null,"updated_at"?: string,"value_date"?: string | null,"value_minor"?: number | null
                  }
                  Update: {
                    "after_overhead"?: boolean | null,"arv_minor"?: number | null,"budget_agorot"?: number | null,"company_id"?: string,"created_at"?: string,"finished_on"?: string | null,"group_id"?: string | null,"id"?: string,"investment_currency"?: string,"land_minor"?: number | null,"name"?: string,"not_relevant"?: (string)[] | null,"purchase_minor"?: number | null,"selling_cost_bp"?: number | null,"state_label"?: string | null,"status"?: Database["public"]['Enums']["project_status"],"sumit_budget_section_id"?: number | null,"units"?: number | null,"updated_at"?: string,"value_date"?: string | null,"value_minor"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "projects_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "projects_group_fkey"
      columns: ["company_id","group_id"]
isOneToOne: false
      referencedRelation: "project_groups"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"push_subscriptions": {
                  Row: {
                    "auth": string,"created_at": string,"endpoint": string,"id": string,"p256dh": string,"updated_at": string,"user_agent": string | null,"user_id": string
                  }
                  Insert: {
                    "auth": string,"created_at"?: string,"endpoint": string,"id"?: string,"p256dh": string,"updated_at"?: string,"user_agent"?: string | null,"user_id": string
                  }
                  Update: {
                    "auth"?: string,"created_at"?: string,"endpoint"?: string,"id"?: string,"p256dh"?: string,"updated_at"?: string,"user_agent"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reassign_undo": {
                  Row: {
                    "after_category_id": string | null,"after_pnl_role": Database["public"]['Enums']["pnl_role"] | null,"after_project_id": string | null,"charge_pick": boolean,"company_id": string,"created_at": string,"id": string,"prior_allocations": NonNullable<Json>,"prior_category_assigned": boolean | null,"prior_category_id": string | null,"prior_category_suggested": boolean | null,"prior_pnl_role": Database["public"]['Enums']["pnl_role"] | null,"prior_project_id": string | null,"prior_review_id": string | null,"prior_user_assigned": boolean,"transaction_id": string,"undone_at": string | null,"written_line": Json | null
                  }
                  Insert: {
                    "after_category_id"?: string | null,"after_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"after_project_id"?: string | null,"charge_pick"?: boolean,"company_id": string,"created_at"?: string,"id"?: string,"prior_allocations": NonNullable<Json>,"prior_category_assigned"?: boolean | null,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean | null,"prior_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"prior_project_id"?: string | null,"prior_review_id"?: string | null,"prior_user_assigned": boolean,"transaction_id": string,"undone_at"?: string | null,"written_line"?: Json | null
                  }
                  Update: {
                    "after_category_id"?: string | null,"after_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"after_project_id"?: string | null,"charge_pick"?: boolean,"company_id"?: string,"created_at"?: string,"id"?: string,"prior_allocations"?: NonNullable<Json>,"prior_category_assigned"?: boolean | null,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean | null,"prior_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"prior_project_id"?: string | null,"prior_review_id"?: string | null,"prior_user_assigned"?: boolean,"transaction_id"?: string,"undone_at"?: string | null,"written_line"?: Json | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "reassign_undo_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reassign_undo_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"recurring_dismissals": {
                  Row: {
                    "alert_key": string,"company_id": string,"dismissed_at": string,"kind": string,"user_id": string
                  }
                  Insert: {
                    "alert_key": string,"company_id": string,"dismissed_at"?: string,"kind": string,"user_id": string
                  }
                  Update: {
                    "alert_key"?: string,"company_id"?: string,"dismissed_at"?: string,"kind"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_dismissals_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"recurring_handovers": {
                  Row: {
                    "company_id": string,"currency": string,"direction": Database["public"]['Enums']["txn_direction"],"from_prior": boolean | null,"pace_set": boolean,"party_id": string,"project_id": string,"same": boolean,"set_at": string,"set_by": string | null,"to_ends_on_prior": string | null,"to_ends_on_prior_at": string | null,"to_pace_prior": string | null,"to_party_id": string,"to_prior": boolean | null
                  }
                  Insert: {
                    "company_id": string,"currency": string,"direction": Database["public"]['Enums']["txn_direction"],"from_prior"?: boolean | null,"pace_set"?: boolean,"party_id": string,"project_id": string,"same": boolean,"set_at"?: string,"set_by"?: string | null,"to_ends_on_prior"?: string | null,"to_ends_on_prior_at"?: string | null,"to_pace_prior"?: string | null,"to_party_id": string,"to_prior"?: boolean | null
                  }
                  Update: {
                    "company_id"?: string,"currency"?: string,"direction"?: Database["public"]['Enums']["txn_direction"],"from_prior"?: boolean | null,"pace_set"?: boolean,"party_id"?: string,"project_id"?: string,"same"?: boolean,"set_at"?: string,"set_by"?: string | null,"to_ends_on_prior"?: string | null,"to_ends_on_prior_at"?: string | null,"to_pace_prior"?: string | null,"to_party_id"?: string,"to_prior"?: boolean | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_handovers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recurring_handovers_project_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"recurring_matches": {
                  Row: {
                    "company_id": string,"direction": Database["public"]['Enums']["txn_direction"],"match_party_id": string,"party_id": string,"same": boolean,"set_at": string,"set_by": string | null
                  }
                  Insert: {
                    "company_id": string,"direction": Database["public"]['Enums']["txn_direction"],"match_party_id": string,"party_id": string,"same": boolean,"set_at"?: string,"set_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"direction"?: Database["public"]['Enums']["txn_direction"],"match_party_id"?: string,"party_id"?: string,"same"?: boolean,"set_at"?: string,"set_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_matches_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"recurring_overrides": {
                  Row: {
                    "company_id": string,"currency": string,"direction": Database["public"]['Enums']["txn_direction"],"ends_on": string | null,"ends_on_set_at": string | null,"id": string,"pace": string | null,"party_id": string,"project_id": string | null,"recurring": boolean | null,"set_at": string,"set_by": string | null,"typical_amount_minor": number | null
                  }
                  Insert: {
                    "company_id": string,"currency": string,"direction": Database["public"]['Enums']["txn_direction"],"ends_on"?: string | null,"ends_on_set_at"?: string | null,"id"?: string,"pace"?: string | null,"party_id": string,"project_id"?: string | null,"recurring"?: boolean | null,"set_at"?: string,"set_by"?: string | null,"typical_amount_minor"?: number | null
                  }
                  Update: {
                    "company_id"?: string,"currency"?: string,"direction"?: Database["public"]['Enums']["txn_direction"],"ends_on"?: string | null,"ends_on_set_at"?: string | null,"id"?: string,"pace"?: string | null,"party_id"?: string,"project_id"?: string | null,"recurring"?: boolean | null,"set_at"?: string,"set_by"?: string | null,"typical_amount_minor"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_overrides_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recurring_overrides_project_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"review_queue": {
                  Row: {
                    "company_id": string,"created_at": string,"doc_fingerprint": string | null,"id": string,"paired_category_id": string | null,"paired_project_id": string | null,"paired_with": string | null,"prior_allocations": Json | null,"prior_category_assigned": boolean | null,"prior_category_id": string | null,"prior_category_suggested": boolean | null,"prior_pnl_role": Database["public"]['Enums']["pnl_role"] | null,"prior_project_assigned": boolean | null,"prior_project_id": string | null,"prior_remembered_category_id": string | null,"prior_user_assigned": boolean | null,"reason": string | null,"resolved_at": string | null,"skipped_by": string | null,"status": Database["public"]['Enums']["review_status"],"transaction_id": string | null,"updated_at": string,"written_remembered_category_id": string | null
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"doc_fingerprint"?: string | null,"id"?: string,"paired_category_id"?: string | null,"paired_project_id"?: string | null,"paired_with"?: string | null,"prior_allocations"?: Json | null,"prior_category_assigned"?: boolean | null,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean | null,"prior_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"prior_project_assigned"?: boolean | null,"prior_project_id"?: string | null,"prior_remembered_category_id"?: string | null,"prior_user_assigned"?: boolean | null,"reason"?: string | null,"resolved_at"?: string | null,"skipped_by"?: string | null,"status"?: Database["public"]['Enums']["review_status"],"transaction_id"?: string | null,"updated_at"?: string,"written_remembered_category_id"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"doc_fingerprint"?: string | null,"id"?: string,"paired_category_id"?: string | null,"paired_project_id"?: string | null,"paired_with"?: string | null,"prior_allocations"?: Json | null,"prior_category_assigned"?: boolean | null,"prior_category_id"?: string | null,"prior_category_suggested"?: boolean | null,"prior_pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"prior_project_assigned"?: boolean | null,"prior_project_id"?: string | null,"prior_remembered_category_id"?: string | null,"prior_user_assigned"?: boolean | null,"reason"?: string | null,"resolved_at"?: string | null,"skipped_by"?: string | null,"status"?: Database["public"]['Enums']["review_status"],"transaction_id"?: string | null,"updated_at"?: string,"written_remembered_category_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "review_queue_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "review_queue_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "review_queue_paired_with_fkey"
      columns: ["paired_with"]
isOneToOne: false
      referencedRelation: "review_queue"
      referencedColumns: ["id"]
    }
                  ]
                },"setup_states": {
                  Row: {
                    "company_id": string,"state": NonNullable<Json>,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "company_id": string,"state"?: NonNullable<Json>,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "company_id"?: string,"state"?: NonNullable<Json>,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "setup_states_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"split_rule_targets": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"month": string | null,"project_id": string,"rule_id": string,"share_bp": number,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"month"?: string | null,"project_id": string,"rule_id": string,"share_bp": number,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"month"?: string | null,"project_id"?: string,"rule_id"?: string,"share_bp"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "split_rule_targets_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "split_rule_targets_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "split_rule_targets_company_id_rule_id_fkey"
      columns: ["company_id","rule_id"]
isOneToOne: false
      referencedRelation: "split_rules"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"split_rules": {
                  Row: {
                    "company_id": string,"created_at": string,"id": string,"label": string,"method": Database["public"]['Enums']["split_method"],"supplier_id": string | null,"updated_at": string
                  }
                  Insert: {
                    "company_id": string,"created_at"?: string,"id"?: string,"label": string,"method": Database["public"]['Enums']["split_method"],"supplier_id"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "company_id"?: string,"created_at"?: string,"id"?: string,"label"?: string,"method"?: Database["public"]['Enums']["split_method"],"supplier_id"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "split_rules_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "split_rules_company_id_supplier_id_fkey"
      columns: ["company_id","supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"suppliers": {
                  Row: {
                    "company_id": string,"company_number": string | null,"created_at": string,"id": string,"name": string,"remembered_category_id": string | null,"remembered_project_id": string | null,"sumit_external_id": number | null,"updated_at": string,"vat_exempt": boolean
                  }
                  Insert: {
                    "company_id": string,"company_number"?: string | null,"created_at"?: string,"id"?: string,"name": string,"remembered_category_id"?: string | null,"remembered_project_id"?: string | null,"sumit_external_id"?: number | null,"updated_at"?: string,"vat_exempt"?: boolean
                  }
                  Update: {
                    "company_id"?: string,"company_number"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"remembered_category_id"?: string | null,"remembered_project_id"?: string | null,"sumit_external_id"?: number | null,"updated_at"?: string,"vat_exempt"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "suppliers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "suppliers_company_id_remembered_category_id_fkey"
      columns: ["company_id","remembered_category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "suppliers_company_id_remembered_project_id_fkey"
      columns: ["company_id","remembered_project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"tag_suggestions": {
                  Row: {
                    "answers": NonNullable<Json>,"company_id": string,"confidence": number,"created_at": string,"id": string,"model_version": string,"response_model": string,"transaction_id": string
                  }
                  Insert: {
                    "answers": NonNullable<Json>,"company_id": string,"confidence": number,"created_at"?: string,"id"?: string,"model_version": string,"response_model": string,"transaction_id": string
                  }
                  Update: {
                    "answers"?: NonNullable<Json>,"company_id"?: string,"confidence"?: number,"created_at"?: string,"id"?: string,"model_version"?: string,"response_model"?: string,"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tag_suggestions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tag_suggestions_company_id_transaction_id_fkey"
      columns: ["company_id","transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"transaction_files": {
                  Row: {
                    "bytes": number,"company_id": string,"created_at": string,"file_name": string,"id": string,"mercury_key": string | null,"mime": string,"note_id": string | null,"removed_at": string | null,"source": string,"storage_path": string,"transaction_id": string,"uploaded_by": string | null
                  }
                  Insert: {
                    "bytes": number,"company_id": string,"created_at"?: string,"file_name": string,"id"?: string,"mercury_key"?: string | null,"mime": string,"note_id"?: string | null,"removed_at"?: string | null,"source": string,"storage_path": string,"transaction_id": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "bytes"?: number,"company_id"?: string,"created_at"?: string,"file_name"?: string,"id"?: string,"mercury_key"?: string | null,"mime"?: string,"note_id"?: string | null,"removed_at"?: string | null,"source"?: string,"storage_path"?: string,"transaction_id"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "transaction_files_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transaction_files_note_id_fkey"
      columns: ["note_id"]
isOneToOne: false
      referencedRelation: "transaction_notes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transaction_files_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"transaction_notes": {
                  Row: {
                    "author_id": string | null,"body": string,"company_id": string,"created_at": string,"edited_in_flow": boolean,"id": string,"removed_at": string | null,"source": string,"transaction_id": string,"updated_at": string
                  }
                  Insert: {
                    "author_id"?: string | null,"body": string,"company_id": string,"created_at"?: string,"edited_in_flow"?: boolean,"id"?: string,"removed_at"?: string | null,"source": string,"transaction_id": string,"updated_at"?: string
                  }
                  Update: {
                    "author_id"?: string | null,"body"?: string,"company_id"?: string,"created_at"?: string,"edited_in_flow"?: boolean,"id"?: string,"removed_at"?: string | null,"source"?: string,"transaction_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transaction_notes_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transaction_notes_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"transactions": {
                  Row: {
                    "amount_gross": number,"amount_net": number,"amount_original": number,"attachments": NonNullable<Json>,"cash_date": string | null,"category_assigned": boolean,"category_id": string | null,"category_suggested": boolean,"company_id": string,"created_at": string,"currency": string,"customer_id": string | null,"description": string,"direction": Database["public"]['Enums']["txn_direction"],"doc_date": string,"doc_kind": Database["public"]['Enums']["doc_kind"],"external_id": string | null,"fx_rate": number | null,"fx_rate_date": string | null,"id": string,"idempotency_key": string,"in_cash_override": boolean | null,"in_pnl_override": boolean | null,"line_status": Database["public"]['Enums']["line_status"],"linked_external_id": string | null,"pnl_role": Database["public"]['Enums']["pnl_role"] | null,"project_assigned": boolean,"project_id": string | null,"provider_meta": NonNullable<Json>,"removed_at": string | null,"source": Database["public"]['Enums']["txn_source"],"supplier_id": string | null,"updated_at": string,"user_assigned": boolean,"vat_amount": number,"vat_status": Database["public"]['Enums']["vat_status"]
                  }
                  Insert: {
                    "amount_gross": number,"amount_net": number,"amount_original": number,"attachments"?: NonNullable<Json>,"cash_date"?: string | null,"category_assigned"?: boolean,"category_id"?: string | null,"category_suggested"?: boolean,"company_id": string,"created_at"?: string,"currency"?: string,"customer_id"?: string | null,"description"?: string,"direction": Database["public"]['Enums']["txn_direction"],"doc_date": string,"doc_kind"?: Database["public"]['Enums']["doc_kind"],"external_id"?: string | null,"fx_rate"?: number | null,"fx_rate_date"?: string | null,"id"?: string,"idempotency_key": string,"in_cash_override"?: boolean | null,"in_pnl_override"?: boolean | null,"line_status"?: Database["public"]['Enums']["line_status"],"linked_external_id"?: string | null,"pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"project_assigned"?: boolean,"project_id"?: string | null,"provider_meta"?: NonNullable<Json>,"removed_at"?: string | null,"source": Database["public"]['Enums']["txn_source"],"supplier_id"?: string | null,"updated_at"?: string,"user_assigned"?: boolean,"vat_amount": number,"vat_status": Database["public"]['Enums']["vat_status"]
                  }
                  Update: {
                    "amount_gross"?: number,"amount_net"?: number,"amount_original"?: number,"attachments"?: NonNullable<Json>,"cash_date"?: string | null,"category_assigned"?: boolean,"category_id"?: string | null,"category_suggested"?: boolean,"company_id"?: string,"created_at"?: string,"currency"?: string,"customer_id"?: string | null,"description"?: string,"direction"?: Database["public"]['Enums']["txn_direction"],"doc_date"?: string,"doc_kind"?: Database["public"]['Enums']["doc_kind"],"external_id"?: string | null,"fx_rate"?: number | null,"fx_rate_date"?: string | null,"id"?: string,"idempotency_key"?: string,"in_cash_override"?: boolean | null,"in_pnl_override"?: boolean | null,"line_status"?: Database["public"]['Enums']["line_status"],"linked_external_id"?: string | null,"pnl_role"?: Database["public"]['Enums']["pnl_role"] | null,"project_assigned"?: boolean,"project_id"?: string | null,"provider_meta"?: NonNullable<Json>,"removed_at"?: string | null,"source"?: Database["public"]['Enums']["txn_source"],"supplier_id"?: string | null,"updated_at"?: string,"user_assigned"?: boolean,"vat_amount"?: number,"vat_status"?: Database["public"]['Enums']["vat_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "transactions_company_id_category_id_fkey"
      columns: ["company_id","category_id"]
isOneToOne: false
      referencedRelation: "categories"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "transactions_company_id_customer_id_fkey"
      columns: ["company_id","customer_id"]
isOneToOne: false
      referencedRelation: "customers"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "transactions_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transactions_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "transactions_company_id_supplier_id_fkey"
      columns: ["company_id","supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"transfer_matches": {
                  Row: {
                    "company_id": string,"in_transaction_id": string,"out_transaction_id": string,"prior": NonNullable<Json>,"same": boolean,"set_at": string,"set_by": string | null
                  }
                  Insert: {
                    "company_id": string,"in_transaction_id": string,"out_transaction_id": string,"prior"?: NonNullable<Json>,"same": boolean,"set_at"?: string,"set_by"?: string | null
                  }
                  Update: {
                    "company_id"?: string,"in_transaction_id"?: string,"out_transaction_id"?: string,"prior"?: NonNullable<Json>,"same"?: boolean,"set_at"?: string,"set_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "transfer_matches_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transfer_matches_company_id_in_transaction_id_fkey"
      columns: ["company_id","in_transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "transfer_matches_company_id_out_transaction_id_fkey"
      columns: ["company_id","out_transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"treasury_yields": {
                  Row: {
                    "fetched_at": string,"on_date": string,"y10_ppm": number | null,"y5_ppm": number | null
                  }
                  Insert: {
                    "fetched_at"?: string,"on_date": string,"y10_ppm"?: number | null,"y5_ppm"?: number | null
                  }
                  Update: {
                    "fetched_at"?: string,"on_date"?: string,"y10_ppm"?: number | null,"y5_ppm"?: number | null
                  }
                  Relationships: [
                    
                  ]
                },"utility_payers": {
                  Row: {
                    "added": boolean,"company_id": string,"created_at": string,"currency": string,"payer": string,"project_id": string,"set_by": string | null,"supplier_id": string,"updated_at": string
                  }
                  Insert: {
                    "added"?: boolean,"company_id": string,"created_at"?: string,"currency": string,"payer"?: string,"project_id": string,"set_by"?: string | null,"supplier_id": string,"updated_at"?: string
                  }
                  Update: {
                    "added"?: boolean,"company_id"?: string,"created_at"?: string,"currency"?: string,"payer"?: string,"project_id"?: string,"set_by"?: string | null,"supplier_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "utility_payers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "utility_payers_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "utility_payers_company_id_supplier_id_fkey"
      columns: ["company_id","supplier_id"]
isOneToOne: false
      referencedRelation: "suppliers"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"utility_refund_answers": {
                  Row: {
                    "bill_transaction_id": string,"company_id": string,"id": string,"keep_category": boolean,"payment_transaction_id": string | null,"refile": Json | null,"set_at": string,"set_by": string | null,"state": string
                  }
                  Insert: {
                    "bill_transaction_id": string,"company_id": string,"id"?: string,"keep_category"?: boolean,"payment_transaction_id"?: string | null,"refile"?: Json | null,"set_at"?: string,"set_by"?: string | null,"state": string
                  }
                  Update: {
                    "bill_transaction_id"?: string,"company_id"?: string,"id"?: string,"keep_category"?: boolean,"payment_transaction_id"?: string | null,"refile"?: Json | null,"set_at"?: string,"set_by"?: string | null,"state"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "utility_refund_answers_company_id_bill_transaction_id_fkey"
      columns: ["company_id","bill_transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    },{
      foreignKeyName: "utility_refund_answers_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "utility_refund_answers_company_id_payment_transaction_id_fkey"
      columns: ["company_id","payment_transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["company_id","id"]
    }
                  ]
                }
          }
          Views: {
            "connector_connection_status": {
                  Row: {
                    "account_labels": Json | null,"accounts_chosen": boolean | null,"company_id": string | null,"connected": boolean | null,"import_from": string | null,"last_error": string | null,"last_sync_at": string | null,"next_attempt_at": string | null,"org_label": string | null,"provider": Database["public"]['Enums']["connector_provider"] | null,"skip_account_ids": (string)[] | null,"skip_count": number | null,"slot": number | null,"sync_account_ids": (string)[] | null,"syncing": boolean | null
                  }
                  Insert: {
                           "account_labels"?: Json | null,"accounts_chosen"?: never,"company_id"?: string | null,"connected"?: never,"import_from"?: string | null,"last_error"?: string | null,"last_sync_at"?: string | null,"next_attempt_at"?: string | null,"org_label"?: string | null,"provider"?: Database["public"]['Enums']["connector_provider"] | null,"skip_account_ids"?: (string)[] | null,"skip_count"?: never,"slot"?: number | null,"sync_account_ids"?: (string)[] | null,"syncing"?: never
                         }
                        Update: {
                           "account_labels"?: Json | null,"accounts_chosen"?: never,"company_id"?: string | null,"connected"?: never,"import_from"?: string | null,"last_error"?: string | null,"last_sync_at"?: string | null,"next_attempt_at"?: string | null,"org_label"?: string | null,"provider"?: Database["public"]['Enums']["connector_provider"] | null,"skip_account_ids"?: (string)[] | null,"skip_count"?: never,"slot"?: number | null,"sync_account_ids"?: (string)[] | null,"syncing"?: never
                         }
                        Relationships: [
                    {
      foreignKeyName: "connector_connections_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                },"loan_balances": {
                  Row: {
                    "balance_minor": number | null,"company_id": string | null,"currency": string | null,"flagged_parts": number | null,"last_paid_on": string | null,"loan_id": string | null,"project_id": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "loans_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "loans_company_id_project_id_fkey"
      columns: ["company_id","project_id"]
isOneToOne: false
      referencedRelation: "projects"
      referencedColumns: ["company_id","id"]
    }
                  ]
                },"loan_unsplit_payments": {
                  Row: {
                    "company_id": string | null,"last_on": string | null,"loan_id": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "loans_company_id_fkey"
      columns: ["company_id"]
isOneToOne: false
      referencedRelation: "companies"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "accept_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"add_transaction_file":
{ Args: { "p_bytes": number,"p_file_name": string,"p_mime": string,"p_note_id": string,"p_path": string,"p_transaction_id": string }; Returns: string
                           },
"add_transaction_note":
{ Args: { "p_body": string,"p_transaction_id": string }; Returns: string
                           },
"answer_loan_escrow_change":
{ Args: { "p_effective_date": string,"p_escrow_minor": number,"p_loan_id": string,"p_note"?: string }; Returns: Json
                           },
"answer_push_prompt":
{ Args: { "p_yes": boolean }; Returns: Json
                           },
"answer_recurring_handover":
{ Args: { "p_currency": string,"p_direction": string,"p_party_id": string,"p_project_id": string,"p_same": boolean,"p_to_party_id": string,"p_today"?: string }; Returns: Json
                           },
"answer_recurring_match":
{ Args: { "p_direction": Database["public"]['Enums']["txn_direction"],"p_match_party_id": string,"p_party_id": string,"p_same": boolean }; Returns: Json
                           },
"answer_transfer_match":
{ Args: { "p_in_transaction_id": string,"p_out_transaction_id": string,"p_same": boolean }; Returns: Json
                           },
"answer_utility_refund":
{ Args: { "p_bill_transaction_id": string,"p_keep_category"?: boolean,"p_payment_transaction_id"?: string,"p_state": string,"p_today"?: string }; Returns: Json
                           },
"apply_starter_categories":
{ Args: { "p_set": string }; Returns: Json
                           },
"approve_jev_booking":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"approve_review_item":
{ Args: { "p_category_id": string,"p_check_shown"?: boolean,"p_id": string,"p_project_id": string,"p_remember"?: boolean,"p_shown_category_id"?: string,"p_shown_project_id"?: string }; Returns: Json
                           },
"approve_shared_whole":
{ Args: { "p_project_id": string,"p_transaction_id": string }; Returns: undefined
                           },
"approve_split_review":
{ Args: { "p_id": string }; Returns: undefined
                           } |
{ Args: { "p_category_id": string,"p_id": string }; Returns: undefined
                           },
"attach_line_document":
{ Args: { "p_document": Json,"p_transaction_id": string }; Returns: Json
                           },
"bump_mcp_rate":
{ Args: { "p_kind": string,"p_token": string,"p_user": string }; Returns: Json
                           },
"bump_report_rate":
{ Args: { "p_user": string }; Returns: Json
                           },
"cancel_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"cash_month_lines":
{ Args: { "p_currency"?: string,"p_limit"?: number,"p_month": string,"p_offset"?: number,"p_side": string }; Returns: Json
                           },
"cash_month_to_day":
{ Args: { "p_day": number,"p_month": string }; Returns: {
              "currency": string,"in_minor": number,"out_minor": number
            }[]
                           },
"cash_months":
{ Args: { "p_months"?: number,"p_today"?: string }; Returns: Json
                           },
"cash_year_months":
{ Args: { "p_today"?: string,"p_year": number }; Returns: Json
                           },
"cash_years":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"claim_connector_refreshes":
{ Args: { "p_limit": number }; Returns: {
              "company_id": string,"forced": boolean,"id": number,"provider": Database["public"]['Enums']["connector_provider"]
            }[]
                           } |
{ Args: { "p_limit": number,"p_provider": Database["public"]['Enums']["connector_provider"] }; Returns: {
              "company_id": string,"forced": boolean,"id": number,"provider": Database["public"]['Enums']["connector_provider"]
            }[]
                           },
"claim_invite_email":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"claim_push_test":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"clear_loan_split":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"clear_loan_split_review":
{ Args: { "p_transaction_id": string }; Returns: undefined
                           },
"collapse_split":
{ Args: { "p_id": string,"p_project_id": string }; Returns: string
                           },
"company_forecast":
{ Args: { "p_detail": string,"p_months": (string)[],"p_today"?: string }; Returns: Json
                           },
"company_forecast_edits_for":
{ Args: { "p_month": string }; Returns: Json
                           },
"company_next_month_inputs":
{ Args: { "p_rest"?: boolean,"p_today"?: string }; Returns: Json
                           },
"company_pnl":
{ Args: { "p_basis": string,"p_company_id": string,"p_from": string,"p_to": string }; Returns: Json
                           },
"company_pnl_basis":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"confirm_loan_split_review":
{ Args: { "p_loan_id": string }; Returns: Json
                           },
"count_transfer_matches":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"count_utility_refunds":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"create_category":
{ Args: { "p_kind": string,"p_name": string }; Returns: string
                           } |
{ Args: { "p_kind": string,"p_name": string,"p_parent_id": string }; Returns: string
                           },
"create_company":
{ Args: { "p_name": string,"p_vat_registered": boolean }; Returns: string
                           },
"create_loan":
{ Args: { "p_company_id": string,"p_loan": Json }; Returns: string
                           },
"create_manual_entry":
{ Args: { "p_category_id"?: string,"p_description": string,"p_direction": string,"p_doc_date": string,"p_gross_agorot": number,"p_kind": string,"p_project_id"?: string,"p_vat_exempt"?: boolean }; Returns: string
                           },
"create_manual_line":
{ Args: { "p_amount_minor": number,"p_category_id": string,"p_cheque_number": string,"p_direction": string,"p_doc_date": string,"p_method": string,"p_payee": string,"p_project_id": string }; Returns: string
                           },
"decline_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"delete_category":
{ Args: { "p_category_id": string }; Returns: Json
                           },
"delete_company":
{ Args: { "p_company_id": string,"p_confirm": string }; Returns: Json
                           },
"delete_loan":
{ Args: { "p_loan_id": string }; Returns: Json
                           },
"delete_loan_payment_change":
{ Args: { "p_change_id": string }; Returns: string
                           },
"delete_loan_rate":
{ Args: { "p_loan_rate_id": string }; Returns: string
                           },
"delete_project":
{ Args: { "p_id": string }; Returns: Json
                           },
"delete_project_group":
{ Args: { "p_id": string }; Returns: Json
                           },
"delete_transaction":
{ Args: { "p_id": string }; Returns: undefined
                           },
"detach_line_document":
{ Args: { "p_sha256": string,"p_transaction_id": string }; Returns: undefined
                           },
"disconnect_connector":
{ Args: { "p_provider": Database["public"]['Enums']["connector_provider"],"p_slot"?: number }; Returns: undefined
                           },
"dismiss_invoice_match":
{ Args: { "p_invoice": string,"p_transaction": string }; Returns: Json
                           },
"dismiss_recurring_alert":
{ Args: { "p_key": string,"p_kind": string }; Returns: Json
                           },
"edit_transaction_note":
{ Args: { "p_body": string,"p_note_id": string }; Returns: Json
                           },
"expected_months":
{ Args: { "p_months"?: number,"p_project_id"?: string,"p_today"?: string }; Returns: Json
                           },
"forecast_overrides_for":
{ Args: { "p_month": string }; Returns: Json
                           },
"forget_line_category":
{ Args: { "p_category_id": string,"p_prior_category_id": string,"p_supplier_id": string }; Returns: Json
                           },
"get_account_lines":
{ Args: { "p_account_id": string,"p_as_of"?: string,"p_currency"?: string,"p_from"?: string,"p_from_start"?: boolean,"p_limit"?: number,"p_offset"?: number,"p_project_id"?: string }; Returns: Json
                           },
"get_breakdown":
{ Args: { "p_basis"?: string,"p_direction": string,"p_from"?: string,"p_group_by"?: string,"p_to"?: string }; Returns: Json
                           },
"get_breakdown_lines":
{ Args: { "p_basis"?: string,"p_currency": string,"p_direction": string,"p_excluded"?: boolean,"p_from"?: string,"p_group_by": string,"p_group_key": string,"p_limit"?: number,"p_offset"?: number,"p_project_id"?: string,"p_to"?: string }; Returns: Json
                           },
"get_dashboard":
{ Args: { "p_basis"?: string,"p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"get_home":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_line_journal":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"get_line_journal_copies":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"get_line_journal_suggestion":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"get_line_meta":
{ Args: { "p_ids": (string)[] }; Returns: Json
                           },
"get_line_split":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"get_loan_split":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"get_member_projection_inputs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_member_report":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_notification_prefs":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_pnl_statement":
{ Args: { "p_basis"?: string,"p_by_project"?: boolean,"p_from"?: string,"p_project_id"?: string,"p_to"?: string }; Returns: Json
                           },
"get_profit_months":
{ Args: { "p_basis"?: string,"p_from"?: string,"p_project_id"?: string,"p_to"?: string }; Returns: Json
                           },
"get_project":
{ Args: { "p_id": string }; Returns: Json
                           } |
{ Args: { "p_basis": string,"p_from"?: string,"p_id": string,"p_lines"?: boolean,"p_to"?: string }; Returns: Json
                           },
"get_project_group":
{ Args: { "p_basis"?: string,"p_from"?: string,"p_id": string,"p_to"?: string }; Returns: Json
                           },
"get_property_return_lines":
{ Args: { "p_category_id"?: string,"p_from"?: string,"p_limit"?: number,"p_line": string,"p_offset"?: number,"p_project_id": string,"p_to"?: string }; Returns: Json
                           },
"get_property_returns":
{ Args: { "p_from"?: string,"p_project_id": string,"p_to"?: string }; Returns: Json
                           },
"get_setup_suggestions":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"get_transaction":
{ Args: { "p_id": string }; Returns: Json
                           },
"get_transaction_thread":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"invite_member":
{ Args: { "p_email": string,"p_role"?: string }; Returns: Json
                           },
"jev_finish_usage":
{ Args: { "p_calls": number,"p_company": string,"p_failed"?: number,"p_input_tokens"?: number,"p_output_tokens"?: number,"p_run": string,"p_tagged"?: number }; Returns: undefined
                           },
"jev_forecast_lines":
{ Args: { "p_company": string,"p_ids": (string)[] }; Returns: Json
                           },
"jev_key_status":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"jev_line_flags":
{ Args: { "p_company": string,"p_ids": (string)[] }; Returns: Json
                           },
"jev_loan_candidates":
{ Args: { "p_company": string }; Returns: Json
                           },
"jev_mark_failed":
{ Args: { "p_company": string,"p_model": string,"p_refused"?: boolean,"p_transaction": string }; Returns: undefined
                           },
"jev_prefill":
{ Args: { "p_category"?: string,"p_company": string,"p_confidence"?: number,"p_model"?: string,"p_project"?: string,"p_transaction": string }; Returns: Json
                           },
"jev_prefill_loan":
{ Args: { "p_company": string,"p_confidence"?: number,"p_loan": string,"p_model"?: string,"p_parts": Json,"p_transaction": string }; Returns: Json
                           },
"jev_projects":
{ Args: { "p_company": string }; Returns: Json
                           },
"jev_refusals_reset":
{ Args: { "p_company": string }; Returns: number
                           },
"jev_release_lease":
{ Args: { "p_holder": string }; Returns: undefined
                           },
"jev_reserve_calls":
{ Args: { "p_company": string,"p_run": string,"p_want": number }; Returns: number
                           },
"jev_suggestions":
{ Args: { "p_transaction_ids": (string)[] }; Returns: Json
                           },
"jev_supplier_history":
{ Args: { "p_company": string,"p_per"?: number,"p_suppliers": (string)[] }; Returns: Json
                           },
"jev_take_lease":
{ Args: { "p_holder": string,"p_seconds"?: number }; Returns: boolean
                           },
"leave_held_change":
{ Args: { "p_review_id": string }; Returns: undefined
                           },
"link_invoice_payment":
{ Args: { "p_invoice": string,"p_transaction": string }; Returns: Json
                           },
"list_auto_assigned_today":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_categories":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_due_connector_refreshes":
{ Args: { "p_limit": number }; Returns: {
              "company_id": string,"id": number,"provider": Database["public"]['Enums']["connector_provider"]
            }[]
                           },
"list_jev_bookings":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_my_companies":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_my_push_devices":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_project_category":
{ Args: { "p_basis"?: string,"p_category": string,"p_currency"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_project": string,"p_to"?: string }; Returns: Json
                           },
"list_project_groups":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_review":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_review_page":
{ Args: { "p_after_created"?: string,"p_after_date"?: string,"p_after_id"?: string,"p_item"?: string,"p_limit"?: number,"p_project"?: string }; Returns: Json
                           },
"list_team":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_transfer_matches":
{ Args: { "p_all"?: boolean }; Returns: Json
                           },
"list_unpaid":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"list_utility_income":
{ Args: { "p_bill_transaction_id": string,"p_months"?: number,"p_today"?: string }; Returns: Json
                           },
"list_utility_months":
{ Args: { "p_project": string,"p_today"?: string }; Returns: Json
                           },
"list_utility_payers":
{ Args: { "p_project_id": string }; Returns: Json
                           },
"list_utility_refunds":
{ Args: { "p_all"?: boolean,"p_project_id"?: string,"p_today"?: string }; Returns: Json
                           },
"loan_outlooks":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"loan_split_review_clearable":
{ Args: { "p_loan_id": string }; Returns: Json
                           },
"lookup_mcp_credential":
{ Args: { "p_pepper_kid": string,"p_token_hash": string }; Returns: Json
                           },
"mark_invite_seen":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"mark_utility_refunds_seen":
{ Args: { "p_project_id": string,"p_today"?: string }; Returns: Json
                           },
"match_lines":
{ Args: { "p_currency"?: string,"p_direction"?: string,"p_rows": Json,"p_window_days"?: number }; Returns: Json
                           },
"mcp_account_balances":
{ Args: { "p_as_of"?: string }; Returns: Json
                           },
"mcp_accounts":
{ Args: Record<PropertyKey, never>; Returns: Json
                           } |
{ Args: { "p_include_archived": boolean }; Returns: Json
                           },
"mcp_add_loan":
{ Args: { "p_amortization_months"?: number,"p_annual_rate_ppm": number,"p_currency": string,"p_escrow_minor": number,"p_idempotency_key": string,"p_interest_only_months"?: number,"p_kind"?: string,"p_name": string,"p_payment_minor": number,"p_principal_minor": number,"p_project_id"?: string,"p_start_date": string,"p_term_months": number }; Returns: Json
                           },
"mcp_add_transaction_note":
{ Args: { "p_body": string,"p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_answer_bank_account":
{ Args: { "p_account_id": string,"p_idempotency_key": string,"p_slot": number,"p_sync": boolean }; Returns: Json
                           },
"mcp_answer_recurring_handover":
{ Args: { "p_currency": string,"p_direction": string,"p_idempotency_key": string,"p_party_id": string,"p_project_id": string,"p_same": boolean,"p_to_party_id": string }; Returns: Json
                           },
"mcp_answer_recurring_match":
{ Args: { "p_direction": string,"p_idempotency_key": string,"p_match_party_id": string,"p_party_id": string,"p_same": boolean }; Returns: Json
                           },
"mcp_answer_transfer_match":
{ Args: { "p_idempotency_key": string,"p_in_transaction_id": string,"p_out_transaction_id": string,"p_same": boolean }; Returns: Json
                           },
"mcp_answer_utility_refund":
{ Args: { "p_bill_transaction_id": string,"p_idempotency_key": string,"p_keep_category"?: boolean,"p_payment_transaction_id"?: string,"p_state": string,"p_today"?: string }; Returns: Json
                           },
"mcp_archive_account":
{ Args: { "p_account_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_assign_expense":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_project_id": string,"p_remember"?: boolean,"p_transaction_id": string,"p_unshare"?: boolean }; Returns: Json
                           },
"mcp_assign_expense_split":
{ Args: { "p_category_id"?: string,"p_idempotency_key": string,"p_shares": Json,"p_transaction_id": string }; Returns: Json
                           },
"mcp_assign_expenses":
{ Args: { "p_idempotency_key": string,"p_items": Json }; Returns: Json
                           },
"mcp_attach_document":
{ Args: { "p_document": Json,"p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_attach_loan_payment":
{ Args: { "p_idempotency_key": string,"p_loan_id": string,"p_parts": Json,"p_transaction_id": string }; Returns: Json
                           },
"mcp_attach_prepaid_refund":
{ Args: { "p_amount_minor"?: number,"p_idempotency_key": string,"p_schedule_id": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_audit_log":
{ Args: { "p_action"?: string,"p_actor_kind"?: string,"p_entity"?: string,"p_entity_id"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_to"?: string }; Returns: Json
                           },
"mcp_balance_sheet":
{ Args: { "p_as_of"?: string,"p_project_id"?: string }; Returns: Json
                           },
"mcp_bank_connections":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mcp_book_line":
{ Args: { "p_currency": string,"p_description": string,"p_direction": string,"p_doc_date": string,"p_idempotency_key": string,"p_legs": Json,"p_project_id"?: string,"p_transaction_id"?: string }; Returns: Json
                           },
"mcp_cash_flow_statement":
{ Args: { "p_from": string,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"mcp_changes_after_close":
{ Args: { "p_limit"?: number,"p_offset"?: number }; Returns: Json
                           },
"mcp_clear_reconciliation_lines":
{ Args: { "p_cleared": boolean,"p_idempotency_key": string,"p_reconciliation_id": string,"p_transaction_ids": (string)[] }; Returns: Json
                           },
"mcp_company_header":
{ Args: { "p_ordered"?: boolean,"p_today"?: string }; Returns: Json
                           },
"mcp_company_loan_currency":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"mcp_confirm_loan_split_review":
{ Args: { "p_idempotency_key": string,"p_loan_id": string }; Returns: Json
                           },
"mcp_create_account":
{ Args: { "p_description"?: string,"p_idempotency_key": string,"p_name": string,"p_type": string }; Returns: Json
                           },
"mcp_create_categories":
{ Args: { "p_idempotency_key": string,"p_items": Json }; Returns: Json
                           },
"mcp_create_category":
{ Args: { "p_idempotency_key": string,"p_kind": string,"p_name": string }; Returns: Json
                           } |
{ Args: { "p_idempotency_key": string,"p_kind": string,"p_name": string,"p_parent_id": string }; Returns: Json
                           },
"mcp_create_fixed_asset":
{ Args: { "p_asset_class": string,"p_cost_basis_minor": number,"p_currency"?: string,"p_description"?: string,"p_expense_category_id"?: string,"p_idempotency_key": string,"p_land_minor"?: number,"p_name": string,"p_placed_in_service": string,"p_prior_depreciation_minor"?: number,"p_prior_through"?: string,"p_project_id"?: string,"p_recovery_years"?: number,"p_salvage_minor"?: number }; Returns: Json
                           },
"mcp_create_journal_entry":
{ Args: { "p_currency": string,"p_description": string,"p_doc_date": string,"p_idempotency_key": string,"p_legs": Json,"p_reference": string }; Returns: Json
                           },
"mcp_create_manual_entry":
{ Args: { "p_amount_minor": number,"p_category_id": string,"p_cheque_number": string,"p_direction": string,"p_doc_date": string,"p_idempotency_key": string,"p_method": string,"p_payee": string,"p_project_id": string }; Returns: Json
                           },
"mcp_create_prepaid_schedule":
{ Args: { "p_amount_minor"?: number,"p_day_of_month"?: number,"p_description"?: string,"p_expense_category_id": string,"p_idempotency_key": string,"p_months": number,"p_prepaid_account_id"?: string,"p_project_id"?: string,"p_start_month": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_create_project":
{ Args: { "p_budget_minor"?: number,"p_idempotency_key": string,"p_name": string,"p_status"?: string,"p_type"?: string }; Returns: Json
                           },
"mcp_create_project_group":
{ Args: { "p_idempotency_key": string,"p_name": string }; Returns: Json
                           },
"mcp_create_projects":
{ Args: { "p_idempotency_key": string,"p_items": Json }; Returns: Json
                           },
"mcp_credential_status":
{ Args: { "p_hint"?: string,"p_user": string }; Returns: Json
                           },
"mcp_delete_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_delete_fixed_asset":
{ Args: { "p_asset_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_delete_loan":
{ Args: { "p_idempotency_key": string,"p_loan_id": string }; Returns: Json
                           },
"mcp_delete_prepaid_schedule":
{ Args: { "p_idempotency_key": string,"p_schedule_id": string }; Returns: Json
                           },
"mcp_delete_project":
{ Args: { "p_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_depreciation_schedule":
{ Args: { "p_project_id"?: string,"p_year"?: number }; Returns: Json
                           },
"mcp_detach_loan_payment":
{ Args: { "p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_dismiss_invoice_match":
{ Args: { "p_idempotency_key": string,"p_invoice_id": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_dispose_fixed_asset":
{ Args: { "p_asset_id": string,"p_disposed_on": string,"p_idempotency_key": string,"p_kind": string,"p_proceeds_minor"?: number }; Returns: Json
                           },
"mcp_edit_transaction_note":
{ Args: { "p_body": string,"p_idempotency_key": string,"p_note_id": string }; Returns: Json
                           },
"mcp_end_prepaid_schedule":
{ Args: { "p_from_month": string,"p_idempotency_key": string,"p_remaining": string,"p_schedule_id": string }; Returns: Json
                           },
"mcp_export_journal":
{ Args: { "p_from": string,"p_max_rows"?: number,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"mcp_general_ledger":
{ Args: { "p_account_id"?: string,"p_currency"?: string,"p_export"?: boolean,"p_from": string,"p_limit"?: number,"p_offset"?: number,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"mcp_get_fixed_asset":
{ Args: { "p_asset_id": string,"p_rows"?: string }; Returns: Json
                           },
"mcp_get_prepaid_schedule":
{ Args: { "p_schedule_id": string }; Returns: Json
                           },
"mcp_get_reconciliation":
{ Args: { "p_limit"?: number,"p_offset"?: number,"p_reconciliation_id": string,"p_uncleared_only"?: boolean }; Returns: Json
                           },
"mcp_hide_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_jev_accuracy":
{ Args: { "p_from"?: string,"p_to"?: string }; Returns: Json
                           },
"mcp_jev_status":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mcp_jev_suggestions":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mcp_journal":
{ Args: { "p_from": string,"p_limit"?: number,"p_offset"?: number,"p_project_id"?: string,"p_to": string }; Returns: Json
                           },
"mcp_journal_entry_history":
{ Args: { "p_journal_entry_id": string }; Returns: Json
                           },
"mcp_leave_held_change":
{ Args: { "p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_line_legs":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"mcp_link_invoice_payment":
{ Args: { "p_idempotency_key": string,"p_invoice_id": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_list_fixed_assets":
{ Args: { "p_project_id"?: string,"p_status"?: string }; Returns: Json
                           },
"mcp_list_loans":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mcp_list_prepaid_schedules":
{ Args: { "p_status"?: string }; Returns: Json
                           },
"mcp_list_reconciliations":
{ Args: { "p_bank_account_id"?: string }; Returns: Json
                           },
"mcp_loan_payments":
{ Args: { "p_loan_id": string }; Returns: Json
                           },
"mcp_mark_utility_refunds_seen":
{ Args: { "p_idempotency_key": string,"p_project_id": string,"p_today"?: string }; Returns: Json
                           },
"mcp_merge_account":
{ Args: { "p_from_account_id": string,"p_idempotency_key": string,"p_into_account_id": string }; Returns: Json
                           },
"mcp_move_category_lines":
{ Args: { "p_from": string,"p_idempotency_key": string,"p_into": string }; Returns: Json
                           },
"mcp_reassign_recurring_charge":
{ Args: { "p_category_id": string,"p_charge_project_id": string,"p_currency": string,"p_direction": string,"p_idempotency_key": string,"p_party_id": string,"p_project_id": string }; Returns: Json
                           },
"mcp_record_history":
{ Args: { "p_limit"?: number,"p_newest_first"?: boolean,"p_offset"?: number,"p_transaction_id": string }; Returns: Json
                           },
"mcp_refile_utility_refund":
{ Args: { "p_bill_transaction_id": string,"p_idempotency_key": string,"p_payment_transaction_id": string }; Returns: Json
                           },
"mcp_refresh_treasury_yields":
{ Args: { "p_idempotency_key": string }; Returns: Json
                           },
"mcp_remember_supplier_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_remove_member":
{ Args: { "p_idempotency_key": string,"p_user_id": string }; Returns: Json
                           },
"mcp_remove_project_forecast_row":
{ Args: { "p_idempotency_key": string,"p_month": string,"p_pace"?: string,"p_project_id": string,"p_row_key": string }; Returns: Json
                           },
"mcp_remove_transaction_file":
{ Args: { "p_file_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_remove_transaction_note":
{ Args: { "p_idempotency_key": string,"p_note_id": string }; Returns: Json
                           },
"mcp_rename_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_name": string }; Returns: Json
                           },
"mcp_rename_company":
{ Args: { "p_idempotency_key": string,"p_name": string }; Returns: Json
                           },
"mcp_reorder_loans":
{ Args: { "p_idempotency_key": string,"p_loan_ids": (string)[] }; Returns: Json
                           },
"mcp_reset_forecast":
{ Args: { "p_idempotency_key": string,"p_month": string }; Returns: Json
                           },
"mcp_reset_project_forecast":
{ Args: { "p_idempotency_key": string,"p_month"?: string,"p_project_id": string }; Returns: Json
                           },
"mcp_restore_account":
{ Args: { "p_account_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_restore_project_forecast_row":
{ Args: { "p_idempotency_key": string,"p_month": string,"p_project_id": string,"p_row_key": string }; Returns: Json
                           },
"mcp_reverse_journal_entry":
{ Args: { "p_doc_date"?: string,"p_idempotency_key": string,"p_journal_entry_id": string,"p_reason"?: string }; Returns: Json
                           },
"mcp_review_anomalies":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"mcp_set_bank_accounts":
{ Args: { "p_account_ids": (string)[],"p_from"?: string,"p_idempotency_key": string,"p_slot": number }; Returns: Json
                           },
"mcp_set_books_closed_through":
{ Args: { "p_date": string,"p_idempotency_key": string,"p_reason"?: string }; Returns: Json
                           },
"mcp_set_cash_basis":
{ Args: { "p_basis": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_category_account":
{ Args: { "p_account_id"?: string,"p_category_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_category_cash":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_in_cash": boolean }; Returns: Json
                           },
"mcp_set_category_group":
{ Args: { "p_category_id": string,"p_group_name": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_category_parent":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_parent_id": string }; Returns: Json
                           },
"mcp_set_category_pnl":
{ Args: { "p_category_id": string,"p_excluded": boolean,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_category_rehab":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_rehab": boolean }; Returns: Json
                           },
"mcp_set_company_currency":
{ Args: { "p_currency": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_expense_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_forecast_item":
{ Args: { "p_idempotency_key": string,"p_item_key": string,"p_month": string,"p_patch": Json }; Returns: Json
                           },
"mcp_set_index_rate":
{ Args: { "p_annual_rate_ppm": number,"p_effective_date": string,"p_idempotency_key": string,"p_rate_index": string }; Returns: Json
                           },
"mcp_set_invoice_paid":
{ Args: { "p_idempotency_key": string,"p_paid": boolean,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_jev_mode":
{ Args: { "p_enabled": boolean,"p_idempotency_key": string,"p_mode"?: string,"p_threshold"?: number }; Returns: Json
                           },
"mcp_set_journal_entry_leg_project":
{ Args: { "p_expected_version": string,"p_idempotency_key": string,"p_journal_entry_id": string,"p_leg_ordinal": number,"p_project_id": string,"p_reason": string }; Returns: Json
                           },
"mcp_set_land_account":
{ Args: { "p_account_id": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_line_cash":
{ Args: { "p_idempotency_key": string,"p_in_cash": boolean,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_line_end_date":
{ Args: { "p_ends_on": string,"p_idempotency_key": string,"p_project_id"?: string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_line_pace":
{ Args: { "p_idempotency_key": string,"p_pace": string,"p_project_id"?: string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_line_pnl":
{ Args: { "p_idempotency_key": string,"p_in_pnl": boolean,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_line_recurring":
{ Args: { "p_idempotency_key": string,"p_project_id"?: string,"p_recurring": boolean,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_line_usual_amount":
{ Args: { "p_amount_minor": number,"p_idempotency_key": string,"p_project_id"?: string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_set_lines_cash":
{ Args: { "p_idempotency_key": string,"p_items": Json }; Returns: Json
                           },
"mcp_set_lines_pnl":
{ Args: { "p_idempotency_key": string,"p_items": Json }; Returns: Json
                           },
"mcp_set_loan_category_from":
{ Args: { "p_apply_to_existing"?: boolean,"p_category_id": string,"p_effective_date": string,"p_idempotency_key": string,"p_loan_id": string,"p_part": string }; Returns: Json
                           },
"mcp_set_loan_closing_paid":
{ Args: { "p_closing_paid_minor": number,"p_idempotency_key": string,"p_loan_id": string }; Returns: Json
                           },
"mcp_set_loan_index":
{ Args: { "p_idempotency_key": string,"p_loan_id": string,"p_margin_ppm": number,"p_rate_index": string }; Returns: Json
                           },
"mcp_set_loan_part_category":
{ Args: { "p_category_id": string,"p_idempotency_key": string,"p_part": string,"p_transaction_ids": (string)[] }; Returns: Json
                           },
"mcp_set_loan_payment":
{ Args: { "p_effective_date": string,"p_escrow_minor": number,"p_idempotency_key": string,"p_loan_id": string,"p_note"?: string,"p_principal_interest_minor"?: number }; Returns: Json
                           },
"mcp_set_loan_rate":
{ Args: { "p_annual_rate_ppm": number,"p_effective_date": string,"p_idempotency_key": string,"p_loan_id": string }; Returns: Json
                           },
"mcp_set_loan_refinance":
{ Args: { "p_idempotency_key": string,"p_loan_id": string,"p_new_loan_id": string }; Returns: Json
                           },
"mcp_set_member_report":
{ Args: { "p_idempotency_key": string,"p_patch": Json }; Returns: Json
                           },
"mcp_set_overhead_project":
{ Args: { "p_idempotency_key": string,"p_project_id": string }; Returns: Json
                           },
"mcp_set_project_forecast_edit":
{ Args: { "p_edit": Json,"p_idempotency_key": string,"p_month": string,"p_project_id": string }; Returns: Json
                           },
"mcp_set_project_group":
{ Args: { "p_group_id": string,"p_idempotency_key": string,"p_project_id": string }; Returns: Json
                           },
"mcp_set_project_investment":
{ Args: { "p_idempotency_key": string,"p_patch": Json,"p_project_id": string }; Returns: Json
                           },
"mcp_set_project_not_relevant":
{ Args: { "p_idempotency_key": string,"p_kind": string,"p_marked": boolean,"p_project_id": string }; Returns: Json
                           },
"mcp_set_reconciliation":
{ Args: { "p_action": string,"p_idempotency_key": string,"p_reason"?: string,"p_reconciliation_id": string }; Returns: Json
                           },
"mcp_set_tax_bracket":
{ Args: { "p_bp": number,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_set_utility_payer":
{ Args: { "p_added"?: boolean,"p_currency": string,"p_idempotency_key": string,"p_payer": string,"p_project_id": string,"p_supplier_id": string }; Returns: Json
                           },
"mcp_split_line":
{ Args: { "p_idempotency_key": string,"p_parts": Json,"p_transaction_id": string }; Returns: Json
                           },
"mcp_start_reconciliation":
{ Args: { "p_bank_account_id": string,"p_clear_all"?: boolean,"p_ending_balance_minor": number,"p_idempotency_key": string,"p_opening_balance_minor"?: number,"p_statement_date": string }; Returns: Json
                           },
"mcp_sync_bank_begin":
{ Args: { "p_idempotency_key": string }; Returns: Json
                           },
"mcp_sync_bank_finish":
{ Args: { "p_job_id": string,"p_response": Json }; Returns: Json
                           },
"mcp_sync_status":
{ Args: { "p_job_id": string }; Returns: Json
                           },
"mcp_trial_balance":
{ Args: { "p_as_of"?: string,"p_project_id"?: string,"p_year_start"?: string }; Returns: Json
                           },
"mcp_undo":
{ Args: { "p_id": string,"p_idempotency_key": string,"p_kind": string }; Returns: Json
                           },
"mcp_undo_batch":
{ Args: { "p_batch_key": string,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_undo_jev_prefill":
{ Args: { "p_idempotency_key": string,"p_transaction_id": string }; Returns: Json
                           },
"mcp_update_account":
{ Args: { "p_account_id": string,"p_description"?: string,"p_idempotency_key": string,"p_name"?: string,"p_type"?: string }; Returns: Json
                           },
"mcp_update_fixed_asset":
{ Args: { "p_asset_id": string,"p_changes": Json,"p_idempotency_key": string }; Returns: Json
                           },
"mcp_update_journal_entry":
{ Args: { "p_description"?: string,"p_doc_date"?: string,"p_expected_version": string,"p_idempotency_key": string,"p_journal_entry_id": string,"p_legs"?: Json,"p_reason": string,"p_reference"?: string,"p_set_reference"?: boolean }; Returns: Json
                           },
"mcp_update_loan":
{ Args: { "p_idempotency_key": string,"p_loan_id": string,"p_patch": Json }; Returns: Json
                           },
"mcp_update_prepaid_schedule":
{ Args: { "p_expense_category_id"?: string,"p_idempotency_key": string,"p_months"?: number,"p_project_id"?: string,"p_schedule_id": string }; Returns: Json
                           },
"mcp_update_project":
{ Args: { "p_id": string,"p_idempotency_key": string,"p_patch": Json }; Returns: Json
                           },
"mcp_verify_audit_trail":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"merge_category":
{ Args: { "p_from": string,"p_into": string }; Returns: undefined
                           },
"missing_bills":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"month_forecast":
{ Args: { "p_month": string,"p_today"?: string }; Returns: Json
                           },
"move_category_lines":
{ Args: { "p_from": string,"p_into": string }; Returns: Json
                           },
"my_invites":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"note_auth_failure":
{ Args: { "p_address": string }; Returns: Json
                           },
"note_connector_failure":
{ Args: { "p_code": string,"p_company": string,"p_provider": Database["public"]['Enums']["connector_provider"],"p_slot"?: number }; Returns: string
                           },
"note_push_results":
{ Args: { "p_gone": (string)[],"p_reminded": (string)[] }; Returns: undefined
                           },
"owner_company_for":
{ Args: { "p_hint"?: string,"p_user": string }; Returns: string
                           },
"party_charges":
{ Args: { "p_id": string,"p_today"?: string }; Returns: Json
                           },
"payment_recurring":
{ Args: { "p_id": string,"p_today"?: string }; Returns: Json
                           },
"project_cash_month_lines":
{ Args: { "p_currency"?: string,"p_limit"?: number,"p_month": string,"p_offset"?: number,"p_project": string,"p_side": string }; Returns: Json
                           },
"project_cash_months":
{ Args: { "p_months"?: number,"p_project": string,"p_today"?: string }; Returns: Json
                           },
"project_cash_year_months":
{ Args: { "p_project": string,"p_today"?: string,"p_year": number }; Returns: Json
                           },
"project_cash_years":
{ Args: { "p_project": string,"p_today"?: string }; Returns: Json
                           },
"project_category_months":
{ Args: { "p_months"?: number,"p_project_id": string,"p_today"?: string }; Returns: Json
                           },
"project_forecast":
{ Args: { "p_currency"?: string,"p_month": string,"p_project": string,"p_today"?: string }; Returns: Json
                           },
"project_forecast_edits_for":
{ Args: { "p_month": string,"p_project_id": string }; Returns: Json
                           },
"project_recurring_changes":
{ Args: { "p_project": string,"p_today"?: string }; Returns: Json
                           },
"project_waiting":
{ Args: { "p_project": string }; Returns: Json
                           },
"projects_cash_month":
{ Args: { "p_month"?: string,"p_project"?: string,"p_today"?: string }; Returns: Json
                           },
"push_claim_targets":
{ Args: { "p_kind": string }; Returns: {
              "auth": string,"claim": Json,"endpoint": string,"fresh": number,"p256dh": string,"user_id": string,"waiting": number
            }[]
                           },
"push_evening_targets":
{ Args: Record<PropertyKey, never>; Returns: {
              "auth": string,"endpoint": string,"p256dh": string,"user_id": string,"waiting": number
            }[]
                           },
"push_release_claims":
{ Args: { "p_claims": Json,"p_kind": string }; Returns: number
                           },
"push_subscribe":
{ Args: { "p_auth": string,"p_endpoint": string,"p_p256dh": string,"p_user_agent"?: string }; Returns: undefined
                           },
"push_test_targets":
{ Args: { "p_user": string }; Returns: {
              "auth": string,"endpoint": string,"p256dh": string,"user_id": string
            }[]
                           },
"push_unsubscribe":
{ Args: { "p_endpoint": string }; Returns: undefined
                           },
"read_jev_api_key":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"reassign_recurring_charge":
{ Args: { "p_category_id": string,"p_charge_project_id": string,"p_currency": string,"p_direction": string,"p_party_id": string,"p_project_id": string }; Returns: Json
                           },
"reassign_transaction":
{ Args: { "p_category_id": string,"p_id": string,"p_project_id": string }; Returns: string
                           },
"receipt_match":
{ Args: { "p_amount_minor": number,"p_doc_date": string,"p_payee": string }; Returns: {
              "amount_minor": number,"description": string,"doc_date": string,"id": string,"source": string
            }[]
                           },
"record_mercury_file":
{ Args: { "p_bytes": number,"p_company": string,"p_file_name": string,"p_mime": string,"p_path": string,"p_transaction_id": string }; Returns: string
                           },
"recurring_amount_changes":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"recurring_changes":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"recurring_party_line":
{ Args: { "p_currency": string,"p_direction": string,"p_party_id": string,"p_project_id"?: string,"p_today"?: string }; Returns: string
                           },
"recurring_schedule":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"recurring_this_month":
{ Args: { "p_today"?: string }; Returns: Json
                           },
"refile_utility_refund":
{ Args: { "p_bill_transaction_id": string,"p_payment_transaction_id": string }; Returns: Json
                           },
"refresh_treasury_yields":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"release_invite_email":
{ Args: { "p_invite_id": string,"p_send": number }; Returns: boolean
                           },
"release_push_test":
{ Args: { "p_claim": number,"p_user": string }; Returns: boolean
                           },
"remember_line_category":
{ Args: { "p_category_id": string,"p_id": string }; Returns: Json
                           },
"remove_member":
{ Args: { "p_user_id": string }; Returns: Json
                           },
"remove_project_forecast_row":
{ Args: { "p_month": string,"p_pace"?: string,"p_project_id": string,"p_row_key": string }; Returns: Json
                           },
"remove_transaction_file":
{ Args: { "p_file_id": string }; Returns: string
                           },
"remove_transaction_note":
{ Args: { "p_note_id": string }; Returns: string
                           },
"rename_category":
{ Args: { "p_category_id": string,"p_name": string }; Returns: Json
                           },
"rename_company":
{ Args: { "p_company_id": string,"p_name": string }; Returns: Json
                           },
"reopen_invite":
{ Args: { "p_invite_id": string }; Returns: Json
                           },
"reopen_review":
{ Args: { "p_id": string }; Returns: undefined
                           },
"reorder_loans":
{ Args: { "p_loan_ids": (string)[] }; Returns: Json
                           },
"replace_connector_connection":
{ Args: { "p_company": string,"p_dek_ciphertext": string,"p_dek_nonce": string,"p_envelope_version": string,"p_kek_version": string,"p_kept"?: Json,"p_key_ciphertext": string,"p_key_nonce": string,"p_provider": Database["public"]['Enums']["connector_provider"],"p_reset"?: boolean,"p_settings": Json,"p_slot"?: number,"p_validated": boolean }; Returns: undefined
                           },
"request_connector_refresh":
{ Args: { "p_provider": Database["public"]['Enums']["connector_provider"] }; Returns: string
                           },
"reset_forecast_month":
{ Args: { "p_month": string }; Returns: number
                           },
"reset_project_forecast":
{ Args: { "p_month"?: string,"p_project_id": string }; Returns: Json
                           },
"resolve_review":
{ Args: { "p_action": string,"p_category_id"?: string,"p_id": string,"p_project_id"?: string,"p_remember"?: boolean,"p_resolve"?: boolean }; Returns: undefined
                           },
"restore_category":
{ Args: { "p_category_id": string }; Returns: Json
                           },
"restore_loan":
{ Args: { "p_loan_id": string }; Returns: Json
                           },
"restore_mcp_credential":
{ Args: { "p_id": string,"p_user": string }; Returns: Json
                           },
"restore_project_forecast_row":
{ Args: { "p_month": string,"p_project_id": string,"p_row_key": string }; Returns: Json
                           },
"review_anomalies":
{ Args: { "p_transaction_ids": (string)[] }; Returns: Json
                           },
"revoke_mcp_credential":
{ Args: { "p_id": string,"p_user": string }; Returns: Json
                           },
"save_line_journal":
{ Args: { "p_legs": Json,"p_transaction_id": string }; Returns: Json
                           },
"save_line_split":
{ Args: { "p_parts": Json,"p_preview"?: boolean,"p_transaction_id": string }; Returns: Json
                           },
"save_loan_payment_change":
{ Args: { "p_change_id"?: string,"p_effective_date": string,"p_escrow_minor": number,"p_loan_id": string,"p_note"?: string }; Returns: string
                           },
"save_loan_rate":
{ Args: { "p_annual_rate_ppm": number,"p_effective_date": string,"p_loan_id": string,"p_loan_rate_id"?: string }; Returns: string
                           },
"save_loan_split":
{ Args: { "p_loan_id": string,"p_parts": Json,"p_preview"?: boolean,"p_transaction_id": string }; Returns: Json
                           },
"save_setup_state":
{ Args: { "p_company_id": string,"p_state": Json }; Returns: undefined
                           },
"save_split":
{ Args: { "p_shares": Json,"p_transaction_id": string }; Returns: undefined
                           },
"search_transactions":
{ Args: { "p_amount_max"?: number,"p_amount_min"?: number,"p_category"?: string,"p_category_exact"?: boolean,"p_direction"?: string,"p_from"?: string,"p_limit"?: number,"p_offset"?: number,"p_project"?: string,"p_query"?: string,"p_scope"?: string,"p_to"?: string }; Returns: Json
                           },
"set_after_overhead":
{ Args: { "p_on": boolean,"p_project_id"?: string }; Returns: undefined
                           },
"set_cash_basis":
{ Args: { "p_basis": string }; Returns: Json
                           },
"set_category_cash":
{ Args: { "p_category_id": string,"p_in_cash": boolean }; Returns: Json
                           },
"set_category_excluded_from_pnl":
{ Args: { "p_excluded": boolean,"p_id": string }; Returns: undefined
                           },
"set_category_group":
{ Args: { "p_category_id": string,"p_group_name": string }; Returns: Json
                           },
"set_category_hidden":
{ Args: { "p_hidden": boolean,"p_id": string }; Returns: undefined
                           },
"set_category_parent":
{ Args: { "p_category_id": string,"p_parent_id": string }; Returns: Json
                           },
"set_category_rehab":
{ Args: { "p_category_id": string,"p_rehab": boolean }; Returns: Json
                           },
"set_company_currency":
{ Args: { "p_currency": string }; Returns: Json
                           },
"set_company_integration":
{ Args: { "p_enabled": boolean,"p_mode"?: string,"p_provider"?: string,"p_threshold"?: number }; Returns: Json
                           },
"set_forecast_item":
{ Args: { "p_item_key": string,"p_month": string,"p_patch": Json }; Returns: Json
                           },
"set_import_from":
{ Args: { "p_from": string,"p_provider": Database["public"]['Enums']["connector_provider"] }; Returns: undefined
                           },
"set_invoice_paid":
{ Args: { "p_id": string,"p_paid": boolean }; Returns: Json
                           },
"set_land_account":
{ Args: { "p_account_id": string }; Returns: Json
                           },
"set_loan_closing_paid":
{ Args: { "p_closing_paid_minor": number,"p_loan_id": string }; Returns: Json
                           },
"set_member_report":
{ Args: { "p_patch": Json }; Returns: Json
                           },
"set_member_role":
{ Args: { "p_role": string,"p_user_id": string }; Returns: Json
                           },
"set_mercury_accounts":
{ Args: { "p_accounts": (string)[],"p_from": string,"p_slot": number }; Returns: Json
                           },
"set_notification_prefs":
{ Args: { "p_evening_reminder"?: boolean,"p_new_transaction"?: boolean,"p_weekly_summary"?: boolean }; Returns: Json
                           },
"set_overhead_project":
{ Args: { "p_project_id": string }; Returns: undefined
                           },
"set_payment_amount":
{ Args: { "p_amount_minor": number,"p_id": string,"p_project_id"?: string }; Returns: Json
                           },
"set_payment_end":
{ Args: { "p_ends_on": string,"p_id": string,"p_project_id"?: string }; Returns: Json
                           },
"set_payment_pace":
{ Args: { "p_id": string,"p_pace": string,"p_project_id"?: string }; Returns: Json
                           },
"set_payment_recurring":
{ Args: { "p_id": string,"p_project_id"?: string,"p_recurring": boolean }; Returns: Json
                           },
"set_project_forecast_edit":
{ Args: { "p_edit": Json,"p_month": string,"p_project_id": string }; Returns: Json
                           },
"set_project_group":
{ Args: { "p_group_id": string,"p_project_id": string }; Returns: Json
                           },
"set_project_investment":
{ Args: { "p_patch": Json,"p_project_id": string }; Returns: Json
                           },
"set_project_not_relevant":
{ Args: { "p_kind": string,"p_marked": boolean,"p_project_id": string }; Returns: Json
                           },
"set_supplier_settings":
{ Args: { "p_id": string,"p_vat_exempt": boolean }; Returns: undefined
                           },
"set_tax_bracket":
{ Args: { "p_bp": number }; Returns: Json
                           },
"set_transaction_cash":
{ Args: { "p_id": string,"p_in_cash": boolean }; Returns: Json
                           },
"set_transaction_category":
{ Args: { "p_category_id": string,"p_id": string,"p_resolve"?: boolean }; Returns: string
                           },
"set_transaction_pnl":
{ Args: { "p_id": string,"p_in_pnl": boolean }; Returns: Json
                           },
"set_utility_payer":
{ Args: { "p_added"?: boolean,"p_currency": string,"p_payer": string,"p_project_id": string,"p_supplier_id": string }; Returns: Json
                           },
"settle_connector_refresh":
{ Args: { "p_id": number,"p_requeue": boolean }; Returns: string
                           },
"stamp_connector_sync":
{ Args: { "p_company": string,"p_provider": Database["public"]['Enums']["connector_provider"],"p_slot"?: number }; Returns: undefined
                           },
"store_mcp_credential":
{ Args: { "p_client"?: string,"p_expires_at": string,"p_hint"?: string,"p_name"?: string,"p_pepper_kid": string,"p_scope": (string)[],"p_token_hash": string,"p_user": string }; Returns: string
                           },
"store_treasury_yields":
{ Args: { "p_rows": Json }; Returns: number
                           },
"switch_company":
{ Args: { "p_company_id": string }; Returns: Json
                           },
"sync_mercury_threads":
{ Args: { "p_company": string,"p_items": Json }; Returns: Json
                           },
"sync_review_queue":
{ Args: { "p_company_id": string }; Returns: number
                           },
"thread_files_purge_skip":
{ Args: { "p_for_good"?: boolean,"p_names": Json }; Returns: number
                           },
"thread_files_to_purge":
{ Args: { "p_limit": number }; Returns: Json
                           },
"touch_mcp_credential":
{ Args: { "p_id": string }; Returns: undefined
                           },
"transaction_thread_counts":
{ Args: { "p_ids": (string)[] }; Returns: Json
                           },
"undismiss_invoice_match":
{ Args: { "p_dismissed_at": string,"p_invoice": string,"p_transaction": string }; Returns: Json
                           },
"undismiss_recurring_alert":
{ Args: { "p_key": string,"p_kind": string }; Returns: Json
                           },
"undo_category_move":
{ Args: { "p_move_id": string }; Returns: undefined
                           },
"undo_jev_booking":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"undo_jev_prefill":
{ Args: { "p_transaction_id": string }; Returns: Json
                           },
"undo_payment_recurring":
{ Args: { "p_ends_on"?: string,"p_id": string,"p_project_id"?: string,"p_recurring": boolean,"p_written_at"?: string }; Returns: Json
                           },
"undo_project_forecast":
{ Args: { "p_project_id": string,"p_undo": Json }; Returns: Json
                           },
"undo_reassign":
{ Args: { "p_id": string }; Returns: undefined
                           },
"undo_reassign_recurring_charge":
{ Args: { "p_undo_ids": (string)[] }; Returns: undefined
                           },
"undo_utility_refile":
{ Args: { "p_bill_transaction_id": string,"p_payment_transaction_id": string }; Returns: Json
                           },
"unmark_utility_refunds_seen":
{ Args: { "p_bill_transaction_ids": (string)[] }; Returns: Json
                           },
"unpaid_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"update_loan":
{ Args: { "p_loan_id": string,"p_patch": Json }; Returns: string
                           },
"upsert_connector_lines":
{ Args: { "p_company": string,"p_expected_prev_cursor": string,"p_lines": Json,"p_next_cursor": string,"p_provider": Database["public"]['Enums']["connector_provider"],"p_slot"?: number }; Returns: Database["public"]['CompositeTypes']["connector_upsert_result"]
                          SetofOptions: {
        from: "*"
        to: "connector_upsert_result"
        isOneToOne: true
        isSetofReturn: false
      } },
"upsert_project":
{ Args: { "p_budget_agorot"?: number,"p_id"?: string,"p_name"?: string,"p_status"?: string,"p_type"?: string }; Returns: string
                           },
"upsert_project_group":
{ Args: { "p_id": string,"p_name": string }; Returns: string
                           },
"weekly_summary":
{ Args: { "p_week_start": string }; Returns: Json
                           }
          }
          Enums: {
            "category_kind": "expense"|"income","connector_provider": "sumit"|"mercury","doc_kind": "invoice"|"receipt"|"invoice_receipt"|"credit"|"expense"|"other","line_status": "pending"|"posted"|"void","loan_kind": "amortizing"|"interest_only"|"balloon"|"demand","loan_split_part": "interest"|"escrow"|"principal"|"fees","loan_status": "open"|"paid_off"|"closed","pnl_role": "project"|"shared"|"overhead","project_status": "active"|"finished","review_status": "open"|"approved"|"skipped"|"changed","split_method": "equal"|"income_share"|"manual"|"worker_days","txn_direction": "income"|"expense","txn_source": "sumit"|"manual"|"photo"|"mercury","vat_status": "source"|"derived"|"assumed"|"unknown"
          }
          CompositeTypes: {
            "connector_upsert_result": {
                        "inserted": number | null,"updated": number | null,"removed": number | null,"skipped": number | null,"held": number | null
                      }
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "category_kind": ["expense", "income"],"connector_provider": ["sumit", "mercury"],"doc_kind": ["invoice", "receipt", "invoice_receipt", "credit", "expense", "other"],"line_status": ["pending", "posted", "void"],"loan_kind": ["amortizing", "interest_only", "balloon", "demand"],"loan_split_part": ["interest", "escrow", "principal", "fees"],"loan_status": ["open", "paid_off", "closed"],"pnl_role": ["project", "shared", "overhead"],"project_status": ["active", "finished"],"review_status": ["open", "approved", "skipped", "changed"],"split_method": ["equal", "income_share", "manual", "worker_days"],"txn_direction": ["income", "expense"],"txn_source": ["sumit", "manual", "photo", "mercury"],"vat_status": ["source", "derived", "assumed", "unknown"]
          }
        }
} as const

