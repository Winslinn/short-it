import { navigate } from '../lib/navigation.js'

export default function Link({ to, onClick, target, replace = false, ...props }) {
  function handleClick(event) {
    onClick?.(event)
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey ||
      (target && target !== '_self')
    ) {
      return
    }
    event.preventDefault()
    navigate(to, { replace })
  }

  return <a href={to} target={target} onClick={handleClick} {...props} />
}
