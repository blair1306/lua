#ifndef LUAVIZ_HOOKS_H
#define LUAVIZ_HOOKS_H

void viz_trace_event(const char *category, const char *name,
                     const char *file, int line, const void *subject,
                     const void *aux, int arg0, int arg1);
void viz_trace_expdesc(const char *file, int line, const void *expdesc,
                       const void *funcstate);
void viz_trace_token(const char *file, int line, const void *lexstate);
void viz_trace_rehash(const char *file, int line, const void *table,
                      const void *extra_key, unsigned int old_asize,
                      unsigned int old_hsize, unsigned int new_asize,
                      unsigned int new_hsize, unsigned int deleted);
void viz_trace_text_event(const char *category, const char *name,
                          const char *file, int line, const void *subject,
                          const void *aux, int arg0, int arg1,
                          const char *text);

#define VIZ_TRACE(category, name, subject, aux, arg0, arg1) \
  viz_trace_event((category), (name), __FILE__, __LINE__, (subject), (aux), \
                  (int)(arg0), (int)(arg1))
#define VIZ_EXPTRACE(exp, fs) \
  viz_trace_expdesc(__FILE__, __LINE__, (exp), (fs))
#define VIZ_TOKEN_TRACE(ls) \
  viz_trace_token(__FILE__, __LINE__, (ls))
#define VIZ_REHASH(t, key, olda, oldh, newa, newh, deleted) \
  viz_trace_rehash(__FILE__, __LINE__, (t), (key), (olda), (oldh), \
                   (newa), (newh), (deleted))
#define VIZ_TRACE_TEXT(category, name, subject, aux, arg0, arg1, text) \
  viz_trace_text_event((category), (name), __FILE__, __LINE__, (subject), \
                       (aux), (int)(arg0), (int)(arg1), (text))

#endif
