import { FiSearch } from 'react-icons/fi'
import './SearchBar.css'

export default function SearchBar({ value, onChange, placeholder = 'Search...', ariaLabel }) {
  return (
    <div className="search-bar">
      <FiSearch size={16} className="search-bar__icon" />
      <input
        type="text"
        aria-label={ariaLabel || placeholder}
        className="search-bar__input"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
