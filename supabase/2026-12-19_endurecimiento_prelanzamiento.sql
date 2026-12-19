-- Aplicada en el proyecto Supabase "Club lusitana" (migración catalogo_endurecimiento_prelanzamiento)
alter function public.catalogo_toca() set search_path = '';
revoke truncate, references, trigger on public.catalogo_admins, public.catalogo_productos, public.catalogo_categorias, public.catalogo_marcas, public.catalogo_internos from anon, authenticated;
revoke all on public.catalogo_admins, public.catalogo_internos from anon;
