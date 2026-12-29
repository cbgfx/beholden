import React from "react";

type ListShellProps = React.HTMLAttributes<HTMLDivElement> & {
  borderColor?: string;
};

export const ListShell = React.forwardRef<HTMLDivElement, ListShellProps>((props, ref) => {
  const {
    children,
    borderColor = "rgba(255,255,255,0.12)",
    style,
    ...rest
  } = props;
  return (
    <div
      ref={ref}
      {...rest}
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        borderTop: `1px solid ${borderColor}`,
        ...style,
      }}
    >
      {children}
    </div>
  );
});

ListShell.displayName = "ListShell";
