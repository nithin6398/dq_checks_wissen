import React, { useState, useEffect } from 'react';
import './BusinessResults.css';

const API = {
  GET_RULES: '/api/rules?active_only=true',
  CREATE_RULE: '/api/rules',
  EXECUTE_RULES: '/api/rules/execute',
  GET_VIOLATIONS: '/api/rules/violations'
};

const RULE_TYPES = [
  { id: 'mandatory', label: 'Mandatory Field Validation' },
  { id: 'threshold', label: 'Threshold Validation (≤ X)' },
  { id: 'cross_column', label: 'Cross-column Validation (A > B)' },
  { id: 'text_comparison', label: 'Text Comparison' },
  { id: 'pattern', label: 'Pattern Validation' },
  { id: 'range', label: 'Range Validation' },
  { id: 'kpi', label: 'KPI Validation' },
  { id: 'aggregate', label: 'Aggregate Validation' },
  { id: 'custom', label: 'Custom Rule (Python/SQL)' },
];

const BusinessResults = ({ analysisResult, formData, onReset }) => {
  const [step, setStep] = useState('CHOICE');
  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState(null);

  // Data & Selection State
  const [availableRules, setAvailableRules] = useState([]);
  const [executionResult, setExecutionResult] = useState(null);
  const [selectedRuleIds, setSelectedRuleIds] = useState([]);
  const [isEditing, setIsEditing] = useState(false);

  // Pagination State (Restored from Old version)
  const [pagination, setPagination] = useState({
    page: 1,
    pageSize: 50,
    total: 0,
    totalPages: 1
  });

  const INITIAL_RULE_STATE = {
    rule_name: '',
    description: '',
    rule_type: 'mandatory',
    severity: 'medium',
    source_column: '',
    threshold_value: '',
    operator: '',
    target_column: '',
    pattern_type: '',
    min_value: '',
    max_value: '',
    custom_pattern: '',
    operator_type: '',
    is_case_sensitive: 'n',
    rule_logic: ''
  };

  const [newRule, setNewRule] = useState(INITIAL_RULE_STATE);

  const filePath = analysisResult?.filepath || '';
  const sourceType = formData?.selectedSource?.toLowerCase() || 'csv';
  const fileName = formData?.selectedFile?.name || formData?.dbConnection?.table || "Unknown Source";
  const columns = analysisResult?.columns || [];

  useEffect(() => {
    fetchRules();
  }, []);

  const fetchRules = async () => {
    try {
      const res = await fetch(API.GET_RULES);
      const data = await res.json();
      setAvailableRules(data.rules || []);
    } catch (e) {
      showNotify('error', "Failed to fetch rules");
    }
  };

  const showNotify = (type, message) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 3000);
  };

  const resetForm = () => {
    setNewRule(INITIAL_RULE_STATE);
    setIsEditing(false);
  };

  // --- PAGINATION HANDLER ---
  const fetchViolations = async (page, sessionIdOverride = null) => {
    const currentSessionId = sessionIdOverride || executionResult?.session_id;
    if (!currentSessionId) return;

    setLoading(true);
    try {
      const res = await fetch(`${API.GET_VIOLATIONS}/${currentSessionId}?page=${page}&page_size=${pagination.pageSize}`);
      const data = await res.json();

      if (res.ok) {
        setExecutionResult(prev => ({
          ...prev,
          violations: data.data || []
        }));

        if (data.pagination) {
          setPagination({
            page: data.pagination.page,
            pageSize: data.pagination.page_size,
            total: data.pagination.total,
            totalPages: data.pagination.total_pages
          });
        }
      }
    } catch (err) {
      showNotify('error', "Network error fetching page");
    } finally {
      setLoading(false);
    }
  };

  const handleSaveRule = async (e) => {
    e.preventDefault();
    setLoading(true);
    
    try {
      const rawPayload = {
        ...newRule,
        is_active: 1,
        threshold_value: newRule.threshold_value !== "" ? parseFloat(newRule.threshold_value) : null,
        min_value: newRule.min_value !== "" ? parseFloat(newRule.min_value) : null,
        max_value: newRule.max_value !== "" ? parseFloat(newRule.max_value) : null,
        case_sensitive: newRule.is_case_sensitive === 'y' ? 1 : 0,
        created_by: 'web_user'
      };

      const url = isEditing ? `${API.CREATE_RULE}/${newRule.rule_id}` : API.CREATE_RULE;
      const res = await fetch(url, {
        method: isEditing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(rawPayload)
      });

      if (res.ok) {
        showNotify('success', `Rule ${isEditing ? 'updated' : 'created'} successfully!`);
        fetchRules();
        setStep('CHOICE');
        resetForm();
      }
    } catch (err) {
      showNotify('error', "Failed to save rule");
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteRule = async (e, id) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to deactivate this rule?")) return;
    try {
      const res = await fetch(`${API.CREATE_RULE}/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_active: 0 })
      });
      if (res.ok) {
        setAvailableRules(prev => prev.filter(r => r.rule_id !== id));
        showNotify('success', "Rule deactivated");
      }
    } catch (err) {
      showNotify('error', "Deactivation failed");
    }
  };

  const handleExecuteRules = async () => {
    setLoading(true);
    try {
      // Unified Payload: Mandatory fields from New, Source object from Old
      const payload = {
        rule_ids: selectedRuleIds,
        source_type: sourceType,
        file_path: filePath,
        mandatory_fields: columns,
        source: {
          source_type: sourceType,
          file_path: filePath
        }
      };

      if (sourceType === 'database' && formData?.dbConnection) {
        const dbConfig = {
          db_type: formData.dbConnection.dbType?.toLowerCase() || 'mysql',
          host: formData.dbConnection.host,
          port: parseInt(formData.dbConnection.port) || 3306,
          database: formData.dbConnection.database,
          table: formData.dbConnection.table,
          user: formData.dbConnection.user,
          password: formData.dbConnection.password
        };
        // Apply both flattened (New) and nested (Old) structures for backend flexibility
        Object.assign(payload, dbConfig);
        payload.source.db_config = dbConfig;
      }

      const res = await fetch(API.EXECUTE_RULES, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      const finalResult = data.data || data;

      setExecutionResult({ 
        ...finalResult, 
        session_id: data.session_id, 
        violations: [] 
      });

      setStep('REPORT');
      if (data.session_id) {
        await fetchViolations(1, data.session_id);
      }
    } catch (err) {
      showNotify('error', 'Execution Failed');
    } finally {
      setLoading(false);
    }
  };

  const renderDynamicFields = () => {
    switch (newRule.rule_type) {
      case 'mandatory':
        return (
          <div className="br-input-group animate-fade-in">
            <label>Column Name</label>
            <input type="text" required placeholder="e.g. email_address"
              value={newRule.source_column} onChange={e => setNewRule({ ...newRule, source_column: e.target.value })} />
          </div>
        );
      case 'threshold':
        return (
          <div className="br-dynamic-section animate-fade-in">
            <div className="br-input-group">
              <label>Column Name</label>
              <input type="text" required value={newRule.source_column} onChange={e => setNewRule({ ...newRule, source_column: e.target.value })} />
            </div>
            <div className="br-row-split">
              <div className="br-input-group">
                <label>Operator</label>
                <select required value={newRule.operator} onChange={e => setNewRule({ ...newRule, operator: e.target.value })}>
                  <option value="">Select</option>
                  <option value="<">{'<'}</option><option value=">">{'>'}</option>
                  <option value="<=">{'<='}</option><option value=">=">{'>='}</option>
                  <option value="=">=</option>
                </select>
              </div>
              <div className="br-input-group">
                <label>Threshold Value</label>
                <input type="number" step="any" required value={newRule.threshold_value} 
                  onChange={e => setNewRule({ ...newRule, threshold_value: e.target.value })} />
              </div>
            </div>
          </div>
        );
      case 'cross_column':
        return (
          <div className="br-row-split animate-fade-in">
            <div className="br-input-group"><label>Column A</label><input type="text" required value={newRule.source_column} onChange={e => setNewRule({ ...newRule, source_column: e.target.value })} /></div>
            <div className="br-input-group"><label>Operator</label><select value={newRule.operator} onChange={e => setNewRule({ ...newRule, operator: e.target.value })}><option value=">">{'>'}</option><option value="<">{'<'}</option><option value="=">=</option></select></div>
            <div className="br-input-group"><label>Column B</label><input type="text" required value={newRule.target_column} onChange={e => setNewRule({ ...newRule, target_column: e.target.value })} /></div>
          </div>
        );
      case 'pattern':
        return (
          <div className="br-dynamic-section animate-fade-in">
            <div className="br-input-group"><label>Column Name</label><input type="text" required value={newRule.source_column} onChange={e => setNewRule({ ...newRule, source_column: e.target.value })} /></div>
            <div className="br-input-group"><label>Pattern Type</label>
              <select required value={newRule.pattern_type} onChange={e => setNewRule({ ...newRule, pattern_type: e.target.value })}>
                <option value="email">Email</option><option value="us_phone">US Phone</option><option value="custom_regex">Custom Regex</option>
              </select>
            </div>
            {newRule.pattern_type === 'custom_regex' && (
              <div className="br-input-group"><label>Regex</label><input type="text" value={newRule.custom_pattern} onChange={e => setNewRule({ ...newRule, custom_pattern: e.target.value })} /></div>
            )}
          </div>
        );
      case 'custom':
        return (
          <div className="br-input-group animate-fade-in">
            <label>Rule Logic (SQL or Python)</label>
            <textarea required placeholder="SELECT * FROM table WHERE..." value={newRule.rule_logic} 
              onChange={e => setNewRule({ ...newRule, rule_logic: e.target.value })} />
          </div>
        );
      default:
        return <p className="br-mono-sub">Additional configuration required for this type.</p>;
    }
  };

  const renderChoiceMenu = () => (
    <div className="br-menu-card animate-fade-in">
      <h3>Business Logic Configuration</h3>
      <p className="br-subtitle">Source: <strong>{fileName}</strong></p>
      <div className="br-action-row">
        <div className="br-action-box" onClick={() => { resetForm(); setStep('CREATE_FORM'); }}>
          <div className="br-icon">+</div>
          <h4>Create New Rule</h4>
          <p>Define custom validation logic.</p>
        </div>
        <div className="br-action-box" onClick={() => setStep('MAPPING')}>
          <div className="br-icon">⚡</div>
          <h4>Run Existing Rules</h4>
          <p>Apply saved templates to this data.</p>
        </div>
      </div>
    </div>
  );

  const renderCreateRuleForm = () => (
    <div className="br-form-card animate-fade-in">
      <h4>{isEditing ? 'Edit Business Rule' : 'Define New Business Rule'}</h4>
      <form onSubmit={handleSaveRule}>
        <div className="br-input-group">
          <label>Rule Name</label>
          <input type="text" required value={newRule.rule_name} onChange={e => setNewRule({ ...newRule, rule_name: e.target.value })} />
        </div>
        <div className="br-row-split">
          <div className="br-input-group">
            <label>Rule Type</label>
            <select value={newRule.rule_type} onChange={e => setNewRule({ ...newRule, rule_type: e.target.value })}>
              {RULE_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </div>
          <div className="br-input-group">
            <label>Severity</label>
            <select value={newRule.severity} onChange={e => setNewRule({ ...newRule, severity: e.target.value })}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </select>
          </div>
        </div>
        <hr className="br-divider" />
        {renderDynamicFields()}
        <div className="br-form-actions">
          <button type="button" className="br-btn-secondary" onClick={() => setStep('CHOICE')}>Cancel</button>
          <button type="submit" className="br-btn-primary" disabled={loading}>Save Rule</button>
        </div>
      </form>
    </div>
  );

  const renderMappingScreen = () => (
    <div className="br-mapping-card animate-fade-in">
      <div className="br-header-split">
        <h4>Select Rules to Execute</h4>
        <button className="br-btn-text" onClick={() => setSelectedRuleIds(selectedRuleIds.length === availableRules.length ? [] : availableRules.map(r => r.rule_id))}>
          {selectedRuleIds.length === availableRules.length ? 'Deselect All' : 'Select All'}
        </button>
      </div>
      <div className="br-scroll-list">
        {availableRules.map(rule => (
          <div key={rule.rule_id} className={`br-check-item ${selectedRuleIds.includes(rule.rule_id) ? 'selected' : ''}`}
            onClick={() => setSelectedRuleIds(prev => prev.includes(rule.rule_id) ? prev.filter(id => id !== rule.rule_id) : [...prev, rule.rule_id])}>
            <div className="br-rule-info">
              <input type="checkbox" checked={selectedRuleIds.includes(rule.rule_id)} readOnly />
              <div className="br-rule-label">
                <strong>{rule.rule_name}</strong>
                <span className="br-rule-meta">{rule.rule_type} • {rule.source_column || 'Any'}</span>
              </div>
            </div>
            <div className="br-rule-actions">
              <button className="br-icon-btn" onClick={(e) => { e.stopPropagation(); setNewRule(rule); setIsEditing(true); setStep('CREATE_FORM'); }}>✎</button>
              <button className="br-icon-btn del" onClick={(e) => handleDeleteRule(e, rule.rule_id)}>×</button>
            </div>
          </div>
        ))}
      </div>
      <div className="br-form-actions">
        <button className="br-btn-secondary" onClick={() => setStep('CHOICE')}>Back</button>
        <button className="br-btn-primary" onClick={handleExecuteRules} disabled={loading || selectedRuleIds.length === 0}>
          {loading ? 'Processing...' : `Execute ${selectedRuleIds.length} Rules`}
        </button>
      </div>
    </div>
  );

  const renderReport = () => {
    if (!executionResult) return null;
    const { dq_score = 0, violations = [], summary = {}, session_id = 'N/A' } = executionResult;
    const scoreClass = dq_score > 80 ? 'good' : dq_score > 50 ? 'avg' : 'poor';

    return (
      <div className="br-results-container animate-fade-in">
        <div className="br-score-header">
          <div className="br-header-titles">
            <h3>Compliance Analysis Report</h3>
            <p className="br-mono-sub">Session ID: {session_id}</p>
            <span className="br-tag-file">Source: {fileName}</span>
          </div>
          <div className={`br-score-circle ${scoreClass}`}>
            <strong>{parseFloat(dq_score).toFixed(1)}%</strong>
            <small>DQ Score</small>
          </div>
        </div>

        <div className="br-stats-grid">
          <div className="stat-card"><span>Total Rows</span><strong>{summary?.total_records_checked || '0'}</strong></div>
          <div className="stat-card fail"><span>Violations Found</span><strong>{pagination.total || violations.length}</strong></div>
        </div>

        {/* Rules Applied Pills Section */}
        <div className="br-rules-applied-section">
          <h4>Rules Applied in this Check</h4>
          <div className="br-rules-pill-container">
            {availableRules.filter(r => selectedRuleIds.includes(r.rule_id)).map(rule => (
              <div key={rule.rule_id} className="br-rule-pill">
                <span className="pill-name">{rule.rule_name}</span>
                <span className="pill-type">{rule.rule_type}</span>
              </div>
            ))}
          </div>
        </div>
        
        <div className="br-violations-section">
          <div className="br-table-wrap">
            <table className="br-table">
              <thead>
                <tr><th>Row</th><th>Column</th><th>Rule</th><th>Actual Value</th><th>Comparison</th></tr>
              </thead>
              <tbody>
                {violations.length > 0 ? violations.map((v, i) => (
                  <tr key={i}>
                    <td>{v.excel_row || v.row_index}</td>
                    <td>{v.column_name}</td>
                    <td>{v.rule_name}</td>
                    <td>{String(v.actual_value ?? 'NULL')}</td>
                    <td>{v.comparison_type || v.expected_value}</td>
                  </tr>
                )) : <tr><td colSpan="5" className="br-safe">✅ No violations found.</td></tr>}
              </tbody>
            </table>
          </div>

          {pagination.totalPages > 1 && (
            <div className="br-pagination-controls">
              <button disabled={pagination.page === 1 || loading} onClick={() => fetchViolations(pagination.page - 1)} className="br-btn-secondary">Previous</button>
              <span className="br-page-info">Page <strong>{pagination.page}</strong> of {pagination.totalPages}</span>
              <button disabled={pagination.page === pagination.totalPages || loading} onClick={() => fetchViolations(pagination.page + 1)} className="br-btn-secondary">Next</button>
            </div>
          )}
        </div>
        
        <button className="br-reset-btn" onClick={onReset}>Return to Dashboard</button>
      </div>
    );
  };

  return (
    <div className="business-results-wrapper">
      {notification && <div className={`br-notification ${notification.type}`}>{notification.message}</div>}
      {step === 'CHOICE' && renderChoiceMenu()}
      {step === 'CREATE_FORM' && renderCreateRuleForm()}
      {step === 'MAPPING' && renderMappingScreen()}
      {step === 'REPORT' && renderReport()}
    </div>
  );
};

export default BusinessResults;