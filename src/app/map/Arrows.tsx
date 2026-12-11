/** Arrow heads for flows: one for the resting state, one for the highlighted one. */
export function Arrows({ id }: { id: string }) {
  return (
    <defs>
      {(['fill-subtle', 'fill-accent'] as const).map((fill, index) => (
        <marker
          key={fill}
          id={`${id}-${index}`}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto-start-reverse"
        >
          <path d="M0 0 8 4 0 8z" className={fill} />
        </marker>
      ))}
    </defs>
  );
}
