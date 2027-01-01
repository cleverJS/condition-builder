import { describe, expect, it } from 'vitest'

import { anyCase } from '../src'
import { KendoFilterAdapter } from '../src/adapters'
import type { FieldNameMapping } from '../src/adapters'

import { forMikroOrm } from './support/adapters'

describe('Field Name Mapping', () => {
  describe('Deserialization with KendoFilterAdapter', () => {
    const adapter = new KendoFilterAdapter()

    it('maps field names during deserialization', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'user_id', operator: 'eq' as const, value: 123 },
          { field: 'created_at', operator: 'gt' as const, value: '2023-01-01' },
        ],
      }

      // Map external field names (snake_case) to internal field names (camelCase)
      const fieldMapping: FieldNameMapping = {
        user_id: 'userId',
        created_at: 'createdAt',
      }

      const result = adapter.deserialize(kendoFilter, { fields: fieldMapping, types: { userId: 'number' } }).build()

      expect(result).toEqual({
        $and: [
          { field: 'userId', op: '$eq', value: 123 },
          { field: 'createdAt', op: '$gt', value: '2023-01-01' },
        ],
      })
    })

    it('works without field mapping', () => {
      const kendoFilter = {
        field: 'name',
        operator: 'eq' as const,
        value: 'John',
      }

      const result = adapter.deserialize(kendoFilter, { fields: ['name'] }).build()

      expect(result).toEqual({ field: 'name', op: '$eq', value: 'John' })
    })

    it('maps nested field names in complex filters', () => {
      const kendoFilter = {
        logic: 'or' as const,
        filters: [
          {
            logic: 'and' as const,
            filters: [
              { field: 'first_name', operator: 'eq' as const, value: 'John' },
              { field: 'last_name', operator: 'eq' as const, value: 'Doe' },
            ],
          },
          { field: 'email_address', operator: 'contains' as const, value: 'example.com' },
        ],
      }

      const fieldMapping: FieldNameMapping = {
        first_name: 'firstName',
        last_name: 'lastName',
        email_address: 'emailAddress',
      }

      const result = adapter.deserialize(kendoFilter, { fields: fieldMapping }).build()

      expect(result).toEqual({
        $or: [
          {
            $and: [
              { field: 'firstName', op: '$eq', value: 'John' },
              { field: 'lastName', op: '$eq', value: 'Doe' },
            ],
          },
          { field: 'emailAddress', op: '$ilike', value: '%example.com%' },
        ],
      })
    })

    it('maps field names that a client writes in another letter case, when anyCase() made the list', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'USER_ID', operator: 'eq' as const, value: 123 },
          { field: 'Status', operator: 'eq' as const, value: 'active' },
        ],
      }
      const fields = anyCase(['status', { user_id: 'userId' }])

      const result = adapter.deserialize(kendoFilter, { fields, types: { userId: 'number' } }).build()

      expect(result).toEqual({
        $and: [
          { field: 'userId', op: '$eq', value: 123 },
          { field: 'status', op: '$eq', value: 'active' },
        ],
      })
      // The same names, compared exactly
      expect(() => adapter.deserialize(kendoFilter, { fields: ['status', { user_id: 'userId' }] })).toThrow("Field 'USER_ID' is not allowed")
    })

    it('keeps unmapped field names as-is', () => {
      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'user_id', operator: 'eq' as const, value: 123 },
          { field: 'status', operator: 'eq' as const, value: 'active' },
        ],
      }

      const fieldMapping: FieldNameMapping = {
        user_id: 'userId',
        // status is not mapped
      }

      const result = adapter.deserialize(kendoFilter, { fields: ['status', fieldMapping], types: { userId: 'number' } }).build()

      expect(result).toEqual({
        $and: [
          { field: 'userId', op: '$eq', value: 123 },
          { field: 'status', op: '$eq', value: 'active' }, // unchanged
        ],
      })
    })
  })

  describe('Round-trip with field mapping', () => {
    it('deserializes and then serializes with consistent field mapping', () => {
      const kendoAdapter = new KendoFilterAdapter()

      const kendoFilter = {
        logic: 'and' as const,
        filters: [
          { field: 'user_id', operator: 'eq' as const, value: 123 },
          { field: 'email_address', operator: 'contains' as const, value: 'example' },
        ],
      }

      // Map external (snake_case) to internal (camelCase) for deserialization
      const deserializeMapping: FieldNameMapping = {
        user_id: 'userId',
        email_address: 'emailAddress',
      }

      // Map internal (camelCase) to database (snake_case) for serialization
      const serializeMapping: FieldNameMapping = {
        userId: 'user_id',
        emailAddress: 'email_address',
      }

      const condition = kendoAdapter.deserialize(kendoFilter, { fields: deserializeMapping, types: { userId: 'number' } }).build()

      // Verify internal representation uses camelCase
      expect(condition).toEqual({
        $and: [
          { field: 'userId', op: '$eq', value: 123 },
          { field: 'emailAddress', op: '$ilike', value: '%example%' },
        ],
      })

      const mikroQuery = forMikroOrm('postgres', condition, serializeMapping)

      // Verify final query uses snake_case
      expect(mikroQuery).toEqual({
        $and: [{ user_id: 123 }, { email_address: { $ilike: '%example%' } }],
      })
    })
  })
})
