// file: src/hooks/useUsers.ts
import { useState, useEffect } from 'react'
import type { UserAccessAssignmentInput } from '@/lib/permissions/types'

export type User = {
  id: string
  userId?: string
  name: string
  password: string
  role: string
  isAdmin?: boolean
  department: string
  departmentLower?: string
  additionalWorkDepartments?: string[]
  commercialName?: string
  email?: string
  phone?: string
  available?: boolean
  isDriver?: boolean
  workerRank?: 'equip' | 'responsable'
  opsChannelsConfigurable?: string[]
  opsEventsConfigurable?: boolean
  opsProjectsConfigurable?: boolean
  canRespondSurveys?: boolean
  isDepartmentRobaLead?: boolean
  isTransportLead?: boolean
  /** Codi centre ADA/Delsys (mòdul Albarans). */
  centreCode?: string | null
  /** Nom LN (Opsia / Espais). */
  liniaNegoci?: string | null
  /** Codi LN Opsia (LN00005…). */
  liniaCodi?: string | null
}

/** Form/API payloads may use `workerRank` as a plain string. */
export type SaveUserInput = Partial<Omit<User, 'workerRank'>> & {
  workerRank?: User['workerRank'] | string
  accessAssignment?: UserAccessAssignmentInput
}

export function useUsers() {
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(false)

  async function fetchUsers() {
    setLoading(true)
    try {
      const res = await fetch('/api/users', { cache: 'no-store' })
      const text = await res.text()
      if (!res.ok) {
        console.error(`❌ fetchUsers failed ${res.status}:`, text)
        throw new Error(`Error fetching users: ${res.status}`)
      }

      const data: unknown = JSON.parse(text)
      const arr: User[] = Array.isArray(data) ? (data as User[]) : []
      arr.sort((a, b) => (a.name || '').localeCompare(b.name || ''))
      setUsers(arr)
    } catch (err) {
      console.error('❌ fetchUsers error:', err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchUsers() }, [])

 async function saveUser(id: string | undefined, data: SaveUserInput) {
    const rankRaw = data.workerRank
    const workerRank: User['workerRank'] | undefined =
      rankRaw === 'equip' || rankRaw === 'responsable' ? rankRaw : undefined

    const payload: SaveUserInput = {
      name:       data.name,
      role:       data.role,
      isAdmin:    data.isAdmin,
      department: data.department,
      additionalWorkDepartments: data.additionalWorkDepartments,
      commercialName: data.commercialName,
      email:      data.email,
      phone:      data.phone,
      available:  data.available,
      isDriver:   data.isDriver,
      workerRank,
      centreCode:
        data.centreCode === undefined
          ? undefined
          : String(data.centreCode ?? '')
              .trim()
              .toUpperCase() || null,
      liniaNegoci:
        data.liniaNegoci === undefined
          ? undefined
          : String(data.liniaNegoci ?? '').trim() || null,
      liniaCodi:
        data.liniaCodi === undefined
          ? undefined
          : String(data.liniaCodi ?? '')
              .trim()
              .toUpperCase() || null,
      opsChannelsConfigurable: data.opsChannelsConfigurable,
      opsEventsConfigurable: data.opsEventsConfigurable,
      opsProjectsConfigurable: data.opsProjectsConfigurable,
      canRespondSurveys: data.canRespondSurveys,
      isDepartmentRobaLead: data.isDepartmentRobaLead,
      isTransportLead: data.isTransportLead,
      accessAssignment: data.accessAssignment,
    }
    if (data.password?.trim()) {
      payload.password = data.password.trim()
    }

    let res: Response
    if (id) {
      res = await fetch(`/api/users/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    } else {
      res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
    }

    const text = await res.text()
    if (!res.ok) {
      console.error(`❌ saveUser failed ${res.status}:`, text)
      throw new Error(`Error saving user (status ${res.status})`)
    }

    await fetchUsers()
  }

  async function deleteUser(id: string) {
    try {
      const res = await fetch(`/api/users/${id}`, { method: 'DELETE' })
      const text = await res.text()
      if (!res.ok) {
        console.error(`❌ deleteUser failed ${res.status}:`, text)
        throw new Error(`Error deleting user: ${res.status}`)
      }
      await fetchUsers()
    } catch (err) {
      console.error('❌ deleteUser error:', err)
      throw err
    }
  }

  return { users, loading, saveUser, deleteUser, fetchUsers }
}
