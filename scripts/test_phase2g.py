import unittest
import numpy as np
from phase2g import euro_map, D, RCDC, norm, threshold, wilson, gate_residual, bench, split
class EvidenceTests(unittest.TestCase):
    def test_taxonomy(self):
        self.assertEqual(euro_map('humanities/history and archaeology/archaeology'),D[0])
        self.assertEqual(euro_map('natural sciences/biological sciences/ecology'),D[3])
        self.assertEqual(euro_map('natural sciences/chemical sciences/organic chemistry'),D[8])
        self.assertEqual(euro_map('engineering and technology/materials engineering'),D[8])
        self.assertEqual(euro_map('medical and health sciences/medical biotechnology'),D[2])
        self.assertIsNone(euro_map('natural sciences'))
        self.assertIsNone(euro_map('ambiguous/oncology'))
    def test_context_not_domain_truth(self):
        self.assertEqual(RCDC[norm('Genetics')],D[2])
        self.assertEqual(RCDC[norm('Machine Learning and Artificial Intelligence')],D[5])
        self.assertNotIn(norm('Building Research Capacity at Institutions with Limited NIH Funding'),RCDC)
    def test_calibration_abstains(self):
        self.assertIsNone(threshold(np.arange(20),np.ones(20)))
        self.assertIsNone(threshold(np.arange(100),np.zeros(100)))
        self.assertIsNotNone(threshold(np.arange(100),np.ones(100)))
    def test_residual_gate(self):
        self.assertTrue(gate_residual({'phase2c_classification_status':'transfer','phase2c_domain_confidence':.59,'phase2d_candidate_fill':False}))
        self.assertFalse(gate_residual({'phase2c_classification_status':'transfer','phase2c_domain_confidence':.60,'phase2d_candidate_fill':False}))
        self.assertFalse(gate_residual({'phase2c_classification_status':'provider_crosswalk','phase2c_domain_confidence':None,'phase2d_candidate_fill':False}))
    def test_groups_not_split_across_providers(self):
        data={'u':{'title':'Same title!','provider':'UKRI','summary':'summary'},'c':{'title':'Same title','provider':'CORDIS','summary':'summary'}}
        parts,_,_=split(data,{'u':[D[0]]},{'c':{D[0]:1}})
        self.assertEqual(sorted(map(len,parts)),[0,0,2])
if __name__=='__main__':unittest.main()
