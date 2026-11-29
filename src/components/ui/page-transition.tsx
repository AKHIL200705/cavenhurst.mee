import { useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

interface PageTransitionProps {
  children: ReactNode;
  /** Changing this key triggers a smooth entry reveal without remounting outer shells. */
  transitionKey?: string;
  className?: string;
}

export function PageTransition({ children, transitionKey, className }: PageTransitionProps) {
  const initialKeyRef = useRef(transitionKey);
  const isNavChange = transitionKey !== undefined && transitionKey !== initialKeyRef.current;

  return (
    <div
      key={transitionKey}
      className={cn("page-transition", isNavChange && "page-transition-nav", className)}
    >
      {children}
    </div>
  );
}
