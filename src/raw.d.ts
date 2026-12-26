declare module '*.json' {
  const data: unknown
  export default data
}
declare module '*.webp' {
  const url: string
  export default url
}
declare module '*.css' {}
declare module '*.xlsx' { const url:string; export default url }
