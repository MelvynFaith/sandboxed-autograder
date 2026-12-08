import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import { homeFor } from './roles.js'

// "/" opens the home of the signed-in role.
function HomeRedirect() {
  const { user } = useAuth()
  return <Navigate replace to={homeFor(user.role)} />
}

export default HomeRedirect
