import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'

// Keeps a role off pages it cannot use; the API enforces the real access, this only avoids dead ends.
function RoleRoute({ allow, children }) {
  const { user } = useAuth()

  if (!allow.includes(user.role)) {
    return <Navigate replace to="/assignments" />
  }

  return children
}

export default RoleRoute
