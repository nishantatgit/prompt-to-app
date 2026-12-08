import { useEffect, useRef } from 'react'

// A success line that takes the place of a form or shows after one. Screen
// readers announce it, and focus moves to it, so someone on a keyboard or a
// screen reader is not left on a button that has just disappeared.
export default function Confirmation({ className = '', children }) {
  const ref = useRef(null)
  useEffect(() => {
    ref.current?.focus()
  }, [])
  return (
    <p ref={ref} role="status" tabIndex={-1} className={`outline-none ${className}`}>
      {children}
    </p>
  )
}
