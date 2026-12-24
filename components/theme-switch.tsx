"use client"

import { useEffect, useId, useState, type ComponentProps } from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

export function ThemeSwitch({ className, ...props }: ComponentProps<"div">) {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  const id = useId()

  useEffect(() => {
    setMounted(true)
  }, [])

  const dark = mounted && resolvedTheme === "dark"

  return (
    <div {...props} className={cn("theme-switch", className)}>
      <div className="theme-switch-row">
        <Moon size={18} strokeWidth={1.8} aria-hidden="true" />
        <label htmlFor={id}>Dunkel</label>
        <Switch
          id={id}
          checked={dark}
          onCheckedChange={(on) => setTheme(on ? "dark" : "light")}
          aria-label="Dunkles Design"
        />
      </div>
      <button type="button" className="nav-item theme-switch-icon" aria-pressed={dark} aria-label="Dunkles Design" onClick={() => setTheme(document.documentElement.classList.contains("dark") ? "light" : "dark")}>
        <Sun className="theme-icon-sun" size={18} strokeWidth={1.8} aria-hidden="true" />
        <Moon className="theme-icon-moon" size={18} strokeWidth={1.8} aria-hidden="true" />
      </button>
    </div>
  )
}
