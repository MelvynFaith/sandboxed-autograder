// The role lists the route guards use (the SRS roles, in the names the API uses).
export const students = ['mahasiswa']
export const staff = ['dosen', 'admin']
export const admins = ['admin']

// Where each role starts: the screen of its main work (the student's assignments, the lecturer's
// management list, the administration).
export function homeFor(role) {
  if (role === 'dosen') {
    return '/lecturer/assignments'
  }
  return role === 'admin' ? '/admin/users' : '/assignments'
}
