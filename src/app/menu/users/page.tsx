// file: src/app/menu/users/page.tsx
'use client'

import React, { useEffect } from 'react'
import { withAdmin } from '@/hooks/withAdmin'
import { useUsers } from '@/hooks/useUsers'
import { normalizeRole } from '@/lib/roles'

import { Button } from '@/components/ui/button'
import { UserTable } from '@/components/users/UserTable'
import UserFormModal from '@/components/users/UserFormModal'
import { Trash2, UserCog } from 'lucide-react'
import ModuleHeader from '@/components/layout/ModuleHeader'
import UserFilters, { UserFiltersState } from '@/components/users/UserFilters'
import FloatingAddButton from '@/components/ui/floating-add-button'
import {
  markAdminUserRequestsRead,
  refreshNotificationSummary,
} from '@/hooks/useAdminNotifications'
import {
  DEFAULT_USER_DEPARTMENT,
  DEPARTMENTS,
  getUserDepartmentSelectOptions,
  normalizeDepartmentLabel,
} from '@/data/departments'
import { matchesUserSearch } from '@/lib/userSearch'


// 🔥 Model unificat amb UserFormModal (id opcional)
export interface AppUser {
  id?: string
  duplicateSourceId?: string
  personId?: string
  name: string
  role: string
  isAdmin?: boolean
  department: string
  additionalWorkDepartments?: string[]
  commercialName?: string
  phone?: string
  email?: string
  opsChannelsConfigurable?: string[]
  opsEventsConfigurable?: boolean
  canRespondSurveys?: boolean
  isDepartmentRobaLead?: boolean
  isTransportLead?: boolean
  centreCode?: string | null
  liniaNegoci?: string | null
  liniaCodi?: string | null

  available?: boolean
  isDriver?: boolean
  workerRank?: string
  opsProjectsConfigurable?: boolean
}

type PendingUserRequest = {
  id: string
  personId?: string
  name?: string
  role?: string
  isAdmin?: boolean
  department?: string
  phone?: string
  email?: string
  available?: boolean
  driver?: { isDriver?: boolean }
  workerRank?: string
}

type RejectRequestResponse = { error?: string }

const formatRoleLabel = (role?: string, isAdmin?: boolean) => {
  if (isAdmin || normalizeRole(role) === 'admin') return 'Admin'
  switch (normalizeRole(role)) {
    case 'direccio':
      return 'Direcció'
    case 'cap':
      return 'Cap Departament'
    case 'supervisor_logistica':
      return 'Supervisor Logística'
    case 'treballador':
      return 'Treballador'
    case 'comercial':
      return 'Comercial'
    case 'observer':
      return 'Observer'
    case 'usuari':
      return 'Usuari'
    default:
      return String(role || '').trim() || '-'
  }
}

const formatDepartmentLabel = (value?: string) => {
  const raw = String(value || '').trim()
  if (!raw) return '-'
  const key = normalizeDepartmentLabel(raw)
  const exact = DEPARTMENTS.find((dep) => normalizeDepartmentLabel(dep) === key)
  if (exact) return exact
  if (key.includes('recursos') && key.includes('humans')) return 'Recursos Humans'
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(' ')
}

function UsersPage() {
  const { users, loading, saveUser, deleteUser, fetchUsers } = useUsers()

  const [modalUser, setModalUser] = React.useState<AppUser | null>(null)
  const [filters, setFilters] = React.useState<UserFiltersState>({})
  const [pendingRequests, setPendingRequests] = React.useState<PendingUserRequest[]>([])
  const [loadingRequests, setLoadingRequests] = React.useState(false)

  const roleOptions = [
    'Admin',
    'Direcció',
    'Cap Departament',
    'Supervisor Logística',
    'Treballador',
    'Observer',
  ]

  const deptOptions = React.useMemo(
    () =>
      getUserDepartmentSelectOptions(
        ...users.map((u) => formatDepartmentLabel(u.department)).filter((d) => d && d !== '-'),
      ),
    [users],
  )

  const loadPendingRequests = React.useCallback(async () => {
    setLoadingRequests(true)
    try {
      const res = await fetch('/api/user-requests?status=pending', { cache: 'no-store' })
      const data = await res.json()
      if (res.ok) {
        setPendingRequests(Array.isArray(data.items) ? data.items : [])
      }
    } catch (err) {
      console.error('Error carregant sol·licituds:', err)
    } finally {
      setLoadingRequests(false)
    }
  }, [])

  const rejectRequest = React.useCallback(async (personId: string) => {
    const reason = window.prompt('Motiu de rebuig', 'No acceptat') || 'No acceptat'
    try {
      const res = await fetch(`/api/user-requests/${personId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      })
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as RejectRequestResponse
        alert(data.error || "No s'ha pogut rebutjar la sol·licitud")
        return
      }
      await loadPendingRequests()
      await refreshNotificationSummary()
    } catch (err) {
      console.error('Error rebutjant sol·licitud:', err)
    }
  }, [loadPendingRequests])

  useEffect(() => {
    markAdminUserRequestsRead().catch(() => {})
    loadPendingRequests().catch(() => {})
  }, [loadPendingRequests])

  // Aplicar filtres
  const filteredUsers = users.filter((u) => {
    const displayRole = formatRoleLabel(u.role, u.isAdmin)
    const displayDepartment = formatDepartmentLabel(u.department)

    const okSearch = matchesUserSearch(
      {
        name: u.name,
        email: u.email,
        phone: u.phone,
        commercialName: u.commercialName,
        role: displayRole,
        department: displayDepartment,
        id: u.id,
      },
      filters.search || ''
    )

    const okDept =
      !filters.department ||
      filters.department === '__all__' ||
      normalizeDepartmentLabel(u.department) === normalizeDepartmentLabel(filters.department)

    const okRole =
      !filters.role ||
      filters.role === '__all__' ||
      displayRole === filters.role

    return okSearch && okDept && okRole
  })

  const displayUsers = filteredUsers.map((u) => ({
    ...u,
    role: formatRoleLabel(u.role, u.isAdmin),
    department: formatDepartmentLabel(u.department),
  }))

  return (
    <div className="p-6 space-y-6">

      {/* Capçalera */}
      <ModuleHeader
        icon={<UserCog className="w-7 h-7 text-indigo-600" />}
        title="Gestió d’Usuaris"
        subtitle="Crea, edita i administra usuaris del sistema"
      />

      {/* Sol·licituds pendents */}
      <div className="rounded-xl bg-white shadow-sm border p-4 space-y-2">
        <div className="flex items-center justify-between">
          <div className="font-semibold text-sm text-gray-700">Sol·licituds pendents</div>
          <Button
            variant="outline"
            onClick={() => loadPendingRequests()}
            className="text-xs"
          >
            Actualitzar
          </Button>
        </div>

        {loadingRequests ? (
          <div className="text-sm text-gray-500">Carregant sol·licituds…</div>
        ) : pendingRequests.length === 0 ? (
          <div className="text-sm text-gray-500">No hi ha sol·licituds pendents</div>
        ) : (
          <div className="space-y-2">
            {pendingRequests.map((req) => (
              <div
                key={req.id}
                className="flex items-center justify-between rounded-lg border border-gray-200 px-3 py-2"
              >
                <div className="text-sm">
                  <div className="font-semibold">{req.name || req.id}</div>
                  <div className="text-xs text-gray-500">
                    {req.department || 'Sense departament'} · {req.role || 'Treballador'}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    className="border-red-300 text-red-600 hover:bg-red-50 px-3"
                    aria-label="Rebutjar sol·licitud"
                    onClick={() => rejectRequest(req.personId || req.id)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                  <Button
                    className="bg-indigo-500 hover:bg-indigo-600 text-white"
                    onClick={() => {
                      setModalUser({
                        id: undefined,
                        personId: req.personId || req.id,
                        name: req.name || req.id,
                        role: req.role || 'treballador',
                        isAdmin: Boolean(req.isAdmin),
                        department: req.department || DEFAULT_USER_DEPARTMENT,
                        phone: req.phone,
                        email: req.email,
                        available: req.available,
                        isDriver: req.driver?.isDriver,
                        workerRank: req.workerRank,
                      })
                    }}
                  >
                    Obrir
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <UserFilters
            filters={filters}
            setFilters={(f) => setFilters((prev) => ({ ...prev, ...f }))}
            departmentOptions={deptOptions}
            roleOptions={roleOptions}
            totalCount={users.length}
            filteredCount={filteredUsers.length}
            users={users.map((u) => ({
              ...u,
              role: formatRoleLabel(u.role, u.isAdmin),
              department: formatDepartmentLabel(u.department),
            }))}
          />

          <div className="flex shrink-0 justify-end lg:pt-6">
            <FloatingAddButton
              onClick={() =>
                setModalUser({
                  id: undefined,
                  name: '',
                  role: 'Treballador',
                  isAdmin: false,
                  department: DEFAULT_USER_DEPARTMENT,
                  phone: '',
                  available: true,
                  isDriver: false,
                  workerRank: 'equip',
                })
              }
            />
          </div>
      </div>

      {/* Taula */}
      {loading ? (
        <div className="text-center text-gray-500">Carregant usuaris…</div>
      ) : (
        <UserTable
          users={displayUsers}
          onEdit={(u) => {
            const original = users.find((item) => item.id === u.id) || u
            setModalUser(original as AppUser)
          }}
          onDuplicate={(u) => {
            const original = users.find((item) => item.id === u.id) || u
            setModalUser({
              ...original,
              id: undefined,
              duplicateSourceId: original.id,
              name: '',
              email: '',
              phone: '',
              commercialName: '',
            } as AppUser)
          }}
          onDelete={deleteUser}
        />
      )}

      {/* Modal */}
      {modalUser && (
        <UserFormModal
          user={{
            id: modalUser.id,
            duplicateSourceId: modalUser.duplicateSourceId,
            personId: modalUser.personId,
            name: modalUser.name,
            role: modalUser.role,
            isAdmin: modalUser.isAdmin ?? false,
            department: modalUser.department,
            additionalWorkDepartments: modalUser.additionalWorkDepartments ?? [],
            commercialName: modalUser.commercialName ?? '',
            phone: modalUser.phone ?? '',
            email: modalUser.email ?? '',
            centreCode: modalUser.centreCode ?? null,
            liniaNegoci: modalUser.liniaNegoci ?? null,
            liniaCodi: modalUser.liniaCodi ?? null,
            available: modalUser.available ?? true,
            driver: { isDriver: modalUser.isDriver ?? false },
            workerRank: modalUser.workerRank ?? 'equip',
            opsChannelsConfigurable: modalUser.opsChannelsConfigurable ?? [],
            opsEventsConfigurable: modalUser.opsEventsConfigurable ?? false,
            opsProjectsConfigurable:
              typeof modalUser.opsProjectsConfigurable === 'boolean'
                ? modalUser.opsProjectsConfigurable
                : true,
            canRespondSurveys: Boolean(modalUser.canRespondSurveys),
            isDepartmentRobaLead: Boolean(modalUser.isDepartmentRobaLead),
            isTransportLead: Boolean(modalUser.isTransportLead),
          }}
          onSubmit={async (data) => {
            if (modalUser.personId) {
              await fetchUsers()
              await loadPendingRequests()
            } else {
              await saveUser(modalUser.id, data)
            }
            setModalUser(null)
          }}
          onAfterAction={() => {
            fetchUsers()
            loadPendingRequests()
            refreshNotificationSummary().catch(() => {})
          }}
          onClose={() => setModalUser(null)}
        />
      )}
    </div>
  )
}

export default withAdmin(UsersPage)
