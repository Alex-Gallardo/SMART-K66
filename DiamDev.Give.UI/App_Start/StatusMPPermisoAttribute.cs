using System;
using System.Web.Mvc;

namespace DiamDev.Give.UI.App_Start
{
    /// <summary>
    /// Permiso de Status MP. La página redirige como el resto de SMART-K66 (al login
    /// sin sesión, a «NoAccess» sin permiso); las acciones de datos responden 401 o
    /// 403 en JSON, porque una redirección le llegaría al navegador como HTML válido.
    /// </summary>
    public sealed class StatusMPPermisoAttribute : PermisoAttribute
    {
        public StatusMPPermisoAttribute(string permiso) : base(permiso) { }

        protected override void HandleUnauthorizedRequest(AuthorizationContext filterContext)
        {
            var user = filterContext.HttpContext.User;
            var autenticado = user != null && user.Identity != null && user.Identity.IsAuthenticated;

            if (!DevuelveJson(filterContext.ActionDescriptor))
            {
                if (autenticado) base.HandleUnauthorizedRequest(filterContext);
                else filterContext.Result = new HttpUnauthorizedResult();
                return;
            }

            var response = filterContext.HttpContext.Response;
            response.StatusCode = autenticado ? 403 : 401;
            response.TrySkipIisCustomErrors = true;
            response.SuppressFormsAuthenticationRedirect = true;
            filterContext.Result = new JsonResult
            {
                Data = new
                {
                    error = autenticado
                        ? "No tienes permiso para consultar Status MP. Solicítalo a IT."
                        : "Tu sesión terminó. Vuelve a iniciar sesión y recarga la página."
                },
                JsonRequestBehavior = JsonRequestBehavior.AllowGet
            };
        }

        private static bool DevuelveJson(ActionDescriptor accion)
        {
            var metodo = accion as ReflectedActionDescriptor;
            return metodo != null &&
                   typeof(JsonResult).IsAssignableFrom(metodo.MethodInfo.ReturnType);
        }
    }
}
